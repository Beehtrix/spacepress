//! Lower the shared Astro/TSX server template language. Imports remain components so a layout
//! used by several pages is compiled once. Unknown host or template behavior stays in the report.
mod slots;

use crate::{
    config::{Entry, Failure, entry, fail},
    project,
};
use oxc_allocator::Allocator;
use oxc_ast::{AstKind, ast::*};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::{GetSpan, SourceType};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Default)]
pub(super) struct Converted {
    pub page: String,
    pub modules: BTreeMap<PathBuf, String>,
    pub inputs: BTreeSet<PathBuf>,
}

/// Check the complete application once on the normal path. When that fails, isolate
/// unsupported source routes and still deliver the rest of the checked application.
pub(super) fn check(
    source: &mut BTreeMap<PathBuf, String>,
    pages: Vec<(usize, PathBuf, Converted)>,
    entries: &mut [Entry],
) -> Result<(), Failure> {
    if pages.is_empty() {
        return project::check(source).map(|_| ());
    }
    let mut all = source.clone();
    let mut claimed: BTreeSet<_> = source
        .keys()
        .filter(|path| path.starts_with("sp/app"))
        .map(|path| path.parent().unwrap().to_owned())
        .collect();
    let mut provisional = claimed.clone();
    let mut collision = false;
    for (_, path, page) in &pages {
        collision |= !provisional.insert(path.parent().unwrap().to_owned());
        all.extend(page.modules.clone());
        all.insert(path.clone(), page.page.clone());
    }
    let mut mapped = BTreeSet::new();
    if !collision && project::check(&all).is_ok() {
        *source = all;
        for (_, _, page) in pages {
            mapped.extend(page.inputs);
        }
    } else {
        let base = source.clone();
        for (index, path, page) in pages {
            let mut individual = base.clone();
            let dir = path.parent().unwrap();
            if collision {
                individual.remove(&dir.join("page.md"));
                individual.remove(&dir.join("page.tsx"));
            }
            individual.extend(page.modules.clone());
            individual.insert(path.clone(), page.page.clone());
            if let Err(error) = project::check(&individual) {
                entries[index] = entry(&entries[index].pointer, "review", error.reason);
            } else {
                if !claimed.insert(dir.to_owned()) {
                    return Err(fail(&entries[index].pointer, "two source files map to the same page"));
                }
                source.extend(page.modules);
                source.insert(path, page.page);
                mapped.extend(page.inputs);
            }
        }
        project::check(source)?;
    }
    for item in entries.iter_mut() {
        if mapped.contains(Path::new(item.pointer.trim_start_matches('/'))) {
            let component = "imported by a converted page as a server component";
            if item.pointer.starts_with("/src/pages/") {
                item.reason.push_str(&format!("; {component}"));
            } else {
                *item = entry(&item.pointer, "mapped", component);
            }
        }
    }
    Ok(())
}

pub(super) fn page(
    root: &Path,
    input: &Path,
    text: &str,
    route: &Path,
    destination: &Path,
) -> Result<Converted, String> {
    let mut converted = Converted::default();
    converted.page = template(
        root,
        input,
        text,
        destination,
        Some(route),
        &mut converted,
        &mut BTreeSet::new(),
    )?;
    Ok(converted)
}

fn split(text: &str) -> Result<(&str, &str), String> {
    let text = text.trim_start_matches('\u{feff}');
    let mut lines = text.split_inclusive('\n');
    let Some(first) = lines.next().filter(|s| s.trim_end() == "---") else {
        return Ok(("", text));
    };
    let mut end = first.len();
    for line in lines {
        if line.trim_end() == "---" {
            return Ok((&text[first.len()..end], &text[end + line.len()..]));
        }
        end += line.len();
    }
    Err("the Astro frontmatter has no closing delimiter".into())
}

fn template(
    root: &Path,
    input: &Path,
    text: &str,
    destination: &Path,
    route: Option<&Path>,
    converted: &mut Converted,
    visiting: &mut BTreeSet<PathBuf>,
) -> Result<String, String> {
    if text.contains("__spAstro") {
        return Err("the template uses the converter's generated binding prefix".into());
    }
    let (front, body) = split(text)?;
    let arena = Allocator::default();
    let parsed = Parser::new(&arena, front, SourceType::ts()).parse();
    if let Some(error) = parsed.diagnostics.first() {
        return Err(format!("could not parse Astro frontmatter: {error}"));
    }
    let mut imports = String::new();
    let mut types = String::new();
    let mut statements = String::new();
    let mut props = false;
    let mut on_demand = false;
    for statement in &parsed.program.body {
        let source = statement.span().source_text(front);
        match statement {
            Statement::ImportDeclaration(decl) => {
                let Some([ImportDeclarationSpecifier::ImportDefaultSpecifier(binding)]) =
                    decl.specifiers.as_ref().map(|s| s.as_slice())
                else {
                    return Err(format!("review Astro frontmatter import {source}"));
                };
                if binding.local.name == "Fragment" {
                    return Err("review this component binding, which shadows Astro Fragment".into());
                }
                let spec = decl.source.value.as_str().unwrap_or("");
                if !spec.starts_with('.')
                    || !spec.ends_with(".astro")
                    || decl.with_clause.is_some()
                    || decl.import_kind.is_type()
                {
                    return Err(format!("review the import of {spec:?} in {}", input.display()));
                }
                let target = root
                    .join(input.parent().expect("source parent"))
                    .join(spec)
                    .canonicalize()
                    .map_err(|e| format!("reading {} import {spec:?}: {e}", input.display()))?;
                let relative = target
                    .strip_prefix(root)
                    .ok()
                    .filter(|p| p.starts_with("src"))
                    .ok_or_else(|| format!("component {spec:?} must resolve inside the source tree"))?;
                let output = Path::new("sp/components/astro")
                    .join(relative.strip_prefix("src").unwrap())
                    .with_extension("tsx");
                if !converted.modules.contains_key(&output) {
                    if !visiting.insert(relative.to_owned()) {
                        return Err(format!("cyclic Astro component import at {}", relative.display()));
                    }
                    let source =
                        fs::read_to_string(&target).map_err(|e| format!("reading {}: {e}", relative.display()))?;
                    let generated = template(root, relative, &source, &output, None, converted, visiting)
                        .map_err(|e| format!("{}: {e}", relative.display()))?;
                    converted.inputs.insert(relative.to_owned());
                    converted.modules.insert(output.clone(), generated);
                    visiting.remove(relative);
                }
                let specifier = relative_import(destination, &output);
                imports.push_str(&format!(
                    "import {{ AstroTemplate as {} }} from {};\n",
                    binding.local.name,
                    serde_json::to_string(&specifier).unwrap()
                ));
            }
            Statement::TSInterfaceDeclaration(decl) => {
                props |= decl.id.name == "Props";
                types.push_str(source);
                types.push('\n');
            }
            Statement::TSTypeAliasDeclaration(decl) => {
                props |= decl.id.name == "Props";
                types.push_str(source);
                types.push('\n');
            }
            Statement::ExportDeclaration(decl)
                if route.is_some()
                    && matches!(
                        &decl.declaration, Declaration::VariableDeclaration(decl) if decl.kind == VariableDeclarationKind::Const
                            && matches!(decl.declarations.as_slice(), [binding] if matches!(&binding.id, BindingPattern::BindingIdentifier(id) if id.name == "prerender") && matches!(&binding.init, Some(Expression::BooleanLiteral(b)) if !b.value))
                    ) =>
            {
                on_demand = true;
            }
            Statement::VariableDeclaration(_)
            | Statement::IfStatement(_)
            | Statement::FunctionDeclaration(_)
            | Statement::ExpressionStatement(_) => {
                statements.push_str(source);
                statements.push('\n');
            }
            _ => return Err(format!("review this Astro frontmatter statement: {source}")),
        }
    }
    if route.is_some_and(|r| r.to_string_lossy().contains('[')) && !on_demand {
        return Err("a dynamic path needs getStaticPaths output or an explicit export const prerender = false".into());
    }
    let signature = if let Some(route) = route {
        let route_id = serde_json::to_string(&route.to_string_lossy()).unwrap();
        if on_demand {
            imports.push_str("export const prerender = false;\n");
        }
        imports.push_str("import type { PageProps } from \"spacepress/app\";\n");
        format!("export default function Page(__spAstroPage: PageProps<{route_id}>)")
    } else {
        imports.push_str(
            "import type { ReactNode } from \"spacepress/app\";\ntype __spAstroSlots = { children?: ReactNode };\n",
        );
        let props = if props { "Props & " } else { "" };
        format!("export function AstroTemplate(__spAstroProps: {props}__spAstroSlots)")
    };
    let module = format!(
        "{imports}{types}\n{signature} {{\n{statements}return (<>{}</>);\n}}\n",
        body.trim()
    );
    let mut module = rewrite(&slots::calls(&module)?, route.is_some(), on_demand, !props)?;
    if module.contains("__spAstroChild(") {
        let helper = PathBuf::from("sp/components/astro-child.ts");
        let spec = serde_json::to_string(&relative_import(destination, &helper)).unwrap();
        module.insert_str(0, &format!("import {{ astroChild as __spAstroChild }} from {spec};\n"));
        converted
            .modules
            .entry(helper)
            .or_insert_with(|| include_str!("templates/child.ts").to_owned());
    }
    Ok(module)
}

fn relative_import(from: &Path, target: &Path) -> String {
    let directory = from.parent().unwrap();
    let common = directory
        .components()
        .zip(target.components())
        .take_while(|(a, b)| a == b)
        .count();
    let mut relative = PathBuf::new();
    for _ in directory.components().skip(common) {
        relative.push("..");
    }
    relative.extend(target.with_extension("").components().skip(common));
    let spec = relative.to_str().unwrap();
    if spec.starts_with("../") {
        spec.to_owned()
    } else {
        format!("./{spec}")
    }
}

fn rewrite(module: &str, page: bool, on_demand: bool, infer_props: bool) -> Result<String, String> {
    let arena = Allocator::default();
    let parsed = Parser::new(&arena, module, SourceType::tsx()).parse();
    if let Some(error) = parsed.diagnostics.first() {
        return Err(format!(
            "the Astro template is outside the supported TSX syntax: {error}"
        ));
    }
    let semantic = SemanticBuilder::new().with_build_nodes(true).build(&parsed.program);
    if !on_demand {
        // A prerendered Astro page reads these values at build time. Re-evaluating them on
        // each WordPress request would change the content, even if the PHP compiles.
        for key in semantic.semantic.scoping().root_unresolved_references().keys() {
            if matches!(
                key.as_str(),
                "Date" | "performance" | "crypto" | "fetch" | "process" | "Bun" | "console"
            ) {
                return Err(format!(
                    "review build-time {key} before converting it to request-time PHP"
                ));
            }
        }
    }
    let nodes = semantic.semantic.nodes();
    let mut edits = Vec::new();
    let mut prop_fields = BTreeSet::new();
    for node in nodes.iter() {
        match node.kind() {
            AstKind::BindingIdentifier(id) if id.name == "Astro" => return Err("this template shadows Astro".into()),
            AstKind::IdentifierReference(id) if id.name == "Astro" => {
                let AstKind::StaticMemberExpression(member) = nodes.parent_kind(node.id()) else {
                    return Err("review the use of the Astro request context".into());
                };
                if !matches!(&member.object, Expression::Identifier(object) if object.name == "Astro") {
                    return Err("review the use of the Astro request context".into());
                }
                let replacement = match member.property.name.as_str() {
                    "slots" if !page => {
                        let AstKind::StaticMemberExpression(method) = nodes.parent_kind(member.node_id.get()) else {
                            return Err("use a literal Astro.slots.has(name) check".into());
                        };
                        let AstKind::CallExpression(call) = nodes.parent_kind(method.node_id.get()) else {
                            return Err("review the Astro.slots method".into());
                        };
                        let [Argument::StringLiteral(literal)] = call.arguments.as_slice() else {
                            return Err("use a literal name in Astro.slots.has".into());
                        };
                        if method.property.name != "has" || call.optional || method.optional {
                            return Err("review the Astro.slots method".into());
                        }
                        let name = literal.value.as_str().ok_or("expected a UTF-8 slot name")?;
                        let field = if name == "default" {
                            "children".to_owned()
                        } else {
                            let field = slots::key(name);
                            prop_fields.insert(field.clone());
                            field
                        };
                        edits.push((call.span, format!("(__spAstroProps.{field} !== undefined)")));
                        continue;
                    }
                    "props" if !page => {
                        let keys: Vec<_> = match nodes.parent_kind(member.node_id.get()) {
                            AstKind::StaticMemberExpression(access) => vec![access.property.name.as_str().to_owned()],
                            AstKind::VariableDeclarator(decl) => {
                                let BindingPattern::ObjectPattern(obj) = &decl.id else {
                                    return Err("destructure named Astro.props fields".into());
                                };
                                if obj.rest.is_some() {
                                    return Err("review rest properties in Astro.props".into());
                                }
                                obj.properties
                                    .iter()
                                    .map(|p| {
                                        p.key
                                            .static_name()
                                            .filter(|_| !p.key.is_computed())
                                            .and_then(|n| n.as_str().map(str::to_owned))
                                            .ok_or_else(|| "review computed keys in Astro.props".to_owned())
                                    })
                                    .collect::<Result<_, _>>()?
                            }
                            _ => return Err("read named Astro.props fields so slot values stay separate".into()),
                        };
                        if keys.iter().any(|k| k == "children") {
                            return Err("review the reserved children prop".into());
                        }
                        if infer_props {
                            prop_fields.extend(keys.iter().map(|k| serde_json::to_string(k).unwrap()));
                        }
                        "__spAstroProps"
                    }
                    "params" if page && on_demand => "__spAstroPage.params",
                    prop => return Err(format!("review Astro.{prop} in this template")),
                };
                edits.push((member.span(), replacement.to_owned()));
            }
            AstKind::IdentifierReference(id) if id.name == "Math" && !on_demand => {
                if !matches!(nodes.parent_kind(node.id()), AstKind::StaticMemberExpression(access) if access.property.name != "random")
                {
                    return Err("review build-time randomness before converting it to request-time PHP".into());
                }
            }
            AstKind::JSXExpressionContainer(container)
                if matches!(
                    nodes.parent_kind(node.id()),
                    AstKind::JSXElement(_) | AstKind::JSXFragment(_)
                ) && !matches!(
                    container.expression,
                    JSXExpression::EmptyExpression(_)
                        | JSXExpression::JSXElement(_)
                        | JSXExpression::JSXFragment(_)
                        | JSXExpression::StringLiteral(_)
                        | JSXExpression::NumericLiteral(_)
                ) =>
            {
                // Astro prints true as text and applies that rule recursively to arrays.
                // React JSX would silently drop it. Keep the expression's single evaluation.
                let span = container.expression.span();
                edits.push((oxc_span::Span::new(span.start, span.start), "__spAstroChild(".into()));
                edits.push((oxc_span::Span::new(span.end, span.end), ")".into()));
            }
            AstKind::JSXElement(element) => {
                let opening = &element.opening_element;
                let JSXElementName::Identifier(tag) = &opening.name else {
                    if matches!(&opening.name, JSXElementName::IdentifierReference(_)) {
                        // An explicitly supplied slot exists even if its expression is null.
                        // Preserve that distinction from a missing slot with an HTML fragment.
                        if element
                            .children
                            .iter()
                            .any(|c| matches!(c, JSXChild::ExpressionContainer(_)))
                            && let Some(close) = &element.closing_element
                        {
                            edits.push((oxc_span::Span::new(opening.span.end, opening.span.end), "<>".into()));
                            edits.push((oxc_span::Span::new(close.span.start, close.span.start), "</>".into()));
                        }
                        continue;
                    }
                    return Err("review this Astro component reference".into());
                };
                let tag = tag.name.as_str();
                if tag == "slot" {
                    if page {
                        return Err("a page cannot declare an Astro slot".into());
                    }
                    let key = match opening.attributes.as_slice() {
                        [] => "children".to_owned(),
                        [JSXAttributeItem::Attribute(attr)] if matches!(&attr.name, JSXAttributeName::Identifier(k) if k.name == "name") =>
                        {
                            let key = slots::key(slots::name(attr)?);
                            prop_fields.insert(key.clone());
                            key
                        }
                        _ => return Err("review attributes on this Astro slot".into()),
                    };
                    if let Some(closing) = &element.closing_element {
                        edits.push((opening.span(), format!("{{__spAstroProps.{key} ?? <>")));
                        edits.push((closing.span(), "</>}".into()));
                    } else {
                        edits.push((opening.span(), format!("{{__spAstroProps.{key}}}")));
                    }
                } else if matches!(
                    tag,
                    "head" | "body" | "html" | "title" | "meta" | "link" | "style" | "script" | "base" | "template"
                ) {
                    return Err(format!(
                        "review <{tag}> rendering and assets before migrating this template"
                    ));
                } else if element.closing_element.is_none()
                    && !matches!(
                        tag,
                        "area" | "br" | "col" | "embed" | "hr" | "img" | "input" | "source" | "track" | "wbr"
                    )
                {
                    return Err(format!("write an explicit closing tag for <{tag}>"));
                }
            }
            AstKind::JSXAttribute(attr) => {
                let JSXAttributeName::Identifier(key) = &attr.name else {
                    return Err(format!(
                        "review Astro directive {}",
                        attr.name.span().source_text(module)
                    ));
                };
                let key = key.name.as_str();
                if matches!(key, "slot" | "key" | "ref" | "dangerouslySetInnerHTML" | "children")
                    || key.to_ascii_lowercase().starts_with("on")
                {
                    return Err(format!("review the {key:?} attribute in this template"));
                }
                if matches!(key, "src" | "href")
                    && matches!(&attr.value, Some(JSXAttributeValue::StringLiteral(literal)) if literal.value.as_str().is_some_and(|s| s.starts_with('.')))
                {
                    return Err("review relative asset and link URLs before moving the template".into());
                }
            }
            AstKind::JSXSpreadAttribute(_) => {
                return Err("review spread attributes and Astro directives before migrating this template".into());
            }
            _ => {}
        }
    }
    if parsed.program.comments.iter().any(|c| {
        nodes
            .iter()
            .any(|node| matches!(node.kind(), AstKind::JSXOpeningElement(el) if el.span.contains_inclusive(c.span)))
    }) {
        return Err("review the comment inside an Astro opening tag".into());
    }
    if !prop_fields.is_empty() {
        let marker = "type __spAstroSlots = { ";
        let start = (module.find(marker).expect("generated component props") + marker.len()) as u32;
        let fields = prop_fields
            .into_iter()
            .map(|key| format!("{key}?: ReactNode; "))
            .collect::<String>();
        edits.push((oxc_span::Span::new(start, start), fields));
    }
    edits.sort_by_key(|(span, _)| (span.start, span.end));
    let mut output = module.to_owned();
    for (span, replacement) in edits.into_iter().rev() {
        output.replace_range(span.start as usize..span.end as usize, &replacement);
    }
    Ok(output)
}
