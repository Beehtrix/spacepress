//! Move a component's directly slotted children into named JSX props, working from the
//! innermost call out. Edits stay anchored to the original AST even when components nest.
use oxc_allocator::Allocator;
use oxc_ast::{AstKind, ast::*};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::{SourceType, Span};
use std::collections::BTreeMap;

pub(super) fn key(name: &str) -> String {
    format!("__spAstroSlot_{}", crate::hex(name))
}

pub(super) fn name<'a>(attr: &'a JSXAttribute<'_>) -> Result<&'a str, String> {
    match &attr.value {
        Some(JSXAttributeValue::StringLiteral(lit)) => lit
            .value
            .as_str()
            .filter(|s| {
                !s.is_empty()
                    && *s != "default"
                    && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
            })
            .ok_or_else(|| "review the literal Astro slot name".into()),
        _ => Err("dynamic Astro slot names require review".into()),
    }
}

fn render(source: &str, span: Span, edits: &mut Vec<(Span, String)>) -> String {
    let mut result = span.source_text(source).to_owned();
    edits.sort_by_key(|(part, _)| std::cmp::Reverse(part.start));
    edits.retain(|(part, text)| {
        if !span.contains_inclusive(*part) {
            return true;
        }
        result.replace_range(
            (part.start - span.start) as usize..(part.end - span.start) as usize,
            text,
        );
        false
    });
    result
}

pub(super) fn calls(source: &str) -> Result<String, String> {
    // The common case only needs the shared TSX parse in the caller. Expression children of a
    // default slot are checked too, so a template with any `{` still parses.
    if !source.contains("slot") && !source.contains('{') {
        return Ok(source.into());
    }
    let arena = Allocator::default();
    let parsed = Parser::new(&arena, source, SourceType::tsx()).parse();
    if let Some(err) = parsed.diagnostics.first() {
        return Err(format!("could not read Astro slots: {err}"));
    }
    let semantic = SemanticBuilder::new().with_build_nodes(true).build(&parsed.program);
    let mut edits = Vec::new();
    // A named child becomes one JSX prop, while Astro re-runs its expressions on every
    // placement. Literal values and direct bindings may safely be read more than once.
    let volatile: Vec<_> = semantic
        .semantic
        .nodes()
        .iter()
        .filter_map(|node| {
            let AstKind::JSXExpressionContainer(container) = node.kind() else {
                return None;
            };
            (!matches!(
                container.expression,
                JSXExpression::Identifier(_)
                    | JSXExpression::StringLiteral(_)
                    | JSXExpression::NumericLiteral(_)
                    | JSXExpression::BooleanLiteral(_)
                    | JSXExpression::NullLiteral(_)
                    | JSXExpression::EmptyExpression(_)
                    | JSXExpression::JSXElement(_)
                    | JSXExpression::JSXFragment(_)
            ))
            .then_some(container.span)
        })
        .collect();
    // Default-slot children also re-run on every placement, but most of them (`items.map(...)`)
    // are safe to read twice. Only operations that visibly change state or return a new value
    // each time are reported.
    let effects: Vec<_> = semantic
        .semantic
        .nodes()
        .iter()
        .filter_map(|node| match node.kind() {
            AstKind::AssignmentExpression(e) => Some(e.span),
            AstKind::UpdateExpression(e) => Some(e.span),
            AstKind::NewExpression(e) => Some(e.span),
            AstKind::CallExpression(call) if has_side_effects(&call.callee) => Some(call.span),
            _ => None,
        })
        .collect();
    let elements: Vec<_> = semantic
        .semantic
        .nodes()
        .iter()
        .filter_map(|node| node.kind().as_jsx_element())
        .collect();
    for call in elements.into_iter().rev() {
        if !matches!(call.opening_element.name, JSXElementName::IdentifierReference(_)) {
            continue;
        }
        let mut props = BTreeMap::new();
        for child in &call.children {
            let named = match child {
                JSXChild::Element(child) => child.opening_element.attributes.iter().any(|attr| {
                    matches!(attr, JSXAttributeItem::Attribute(a) if matches!(&a.name, JSXAttributeName::Identifier(k) if k.name == "slot"))
                }),
                _ => false,
            };
            if !named {
                let span = match child {
                    JSXChild::Element(child) => child.span,
                    JSXChild::ExpressionContainer(container) => container.span,
                    JSXChild::Fragment(fragment) => fragment.span,
                    _ => continue,
                };
                if effects.iter().any(|effect| span.contains_inclusive(*effect)) {
                    return Err("review default slot expressions that Astro can evaluate on each placement".into());
                }
                continue;
            }
            let JSXChild::Element(child) = child else {
                continue;
            };
            let open = &child.opening_element;
            let Some(attr) = open.attributes.iter().find_map(|attr| match attr {
                JSXAttributeItem::Attribute(a) if matches!(&a.name, JSXAttributeName::Identifier(k) if k.name == "slot") => Some(a),
                _ => None,
            }) else { continue; };
            let key = key(name(attr)?);
            if volatile.iter().any(|span| child.span.contains_inclusive(*span)) {
                return Err("review named slot expressions that Astro can evaluate on each placement".into());
            }
            if matches!(&open.name, JSXElementName::IdentifierReference(id) if id.name == "Fragment") {
                if open.attributes.len() != 1 {
                    return Err("review attributes on the slotted Astro Fragment".into());
                }
                if let Some(close) = &child.closing_element {
                    edits.push((open.span, "<>".into()));
                    edits.push((close.span, "</>".into()));
                } else {
                    edits.push((open.span, "<></>".into()));
                }
            } else {
                edits.push((attr.span, String::new()));
            }
            let value = render(source, child.span, &mut edits);
            // Forwarding registers a slot even when the caller supplies no content. The
            // fragment also keeps the inner slot in JSX child position for its rewrite.
            let value = if matches!(&open.name, JSXElementName::Identifier(tag) if tag.name == "slot") {
                format!("<>{value}</>")
            } else {
                value
            };
            if props.insert(key, value).is_some() {
                return Err("multiple children assigned to one named slot require review".into());
            }
            edits.push((child.span, String::new()));
        }
        if !props.is_empty() {
            let at = call.opening_element.span.end - 1;
            let fields = props
                .into_iter()
                .map(|(key, value)| format!(" {key}={{{value}}}"))
                .collect::<String>();
            edits.push((Span::new(at, at), fields));
        }
    }
    Ok(render(source, parsed.program.span, &mut edits))
}

/// A call whose result or effect differs between two evaluations: mutating array and iterator
/// methods, and the common sources of fresh values.
fn has_side_effects(callee: &Expression<'_>) -> bool {
    let Expression::StaticMemberExpression(member) = callee.get_inner_expression() else {
        return false;
    };
    let property = member.property.name.as_str();
    if matches!(
        property,
        "shift" | "pop" | "push" | "unshift" | "splice" | "sort" | "reverse" | "next" | "random" | "now" | "randomUUID"
    ) {
        return true;
    }
    false
}
