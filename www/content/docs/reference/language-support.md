---
title: Tested Compiler Compatibility
description: Fixture-backed inventory of supported TypeScript constructs, intentional divergences, and compiler refusals.
order: 2
status: published
publishedAt: 2026-11-21T09:22:00.000Z
---
# Tested compiler compatibility

Generated from `tests/compatibility/registry.json`; run `python3 scripts/compiler-contracts.py` to update.

This is a growing evidence inventory, not an exhaustive language specification. Refusals are verified by running
`spacepress check --json` on each registered fixture in `tests/compiler_contracts.rs`. Supported behavior and intentional
differences link to their executable evidence. A silent, undocumented mismatch is a bug, not an exclusion.

String semantics here describe the current implementation; changes require updating the evidence and this registry.

## classes

Status: **supported**.

Named module-level classes compile inside callbacks: constructors, public fields and typed parameter properties, methods, lexical this in arrows, static members, named inheritance, super and instanceof. Constructors and methods accept rest parameters. Private names (#field, #method, static #x, #x in value) are per declaring class: subclasses get separate slots, private state is invisible to enumeration/JSON/clone, and foreign receivers throw TypeError. Classes extending Error/TypeError/RangeError/SyntaxError get non-enumerable message/cause/stack, prototype name/message/toString, instanceof along the chain, and keep their identity through throw/catch; stack is the header line without frames and Error.captureStackTrace sets it. Class and static get/set accessors dispatch after own data and before methods; getter-only writes are refused or throw TypeError; super reads parent getters; class toJSON methods run in JSON.stringify. Classes in imported JavaScript need no annotations and use checked values; class method values keep one identity per class. Instances share object identity; JSON and clone boundaries expose only own fields and drop class identity. See config-api.md for initialization, inference and refusal limits.

Evidence: `tests/compiler_contracts.rs` (`classes_match_node_through_generated_php_and_wire_client_types`)

## error-constructors

Status: **supported**.

Error, TypeError, RangeError and SyntaxError are globals in typed code, imported JavaScript and configuration evaluation, from one list (ERROR_CONSTRUCTORS in src/builtins.rs, generated into SpacePress\Builtins for the runtime). Calling or constructing one gives name, message, String() and a frameless stack as in JavaScript. instanceof matches the constructor and Error, also for errors the runtime throws, such as the SyntaxError from JSON.parse. Classes can extend any of them. Configuration evaluation can reference them and read typeof but refuses construction, because errors are runtime values. ReferenceError, EvalError, URIError and AggregateError are not globals.

Evidence: `tests/compiler_contracts.rs` (`private_names_accessors_and_imported_javascript_classes_match_node`)

## javascript-promises

Status: **supported**.

Imported JavaScript can hold promises as values: new Promise, then/catch/finally, Promise.resolve/reject/all/allSettled/any/race/withResolvers and async callbacks. Reactions run on a deterministic per-request job queue in ECMA-262 order, and async bodies run on PHP Fibers. The queue drains to empty at handler end; an unhandled rejection is then a runtime error, and so is a promise nothing can settle (no job or timer is left). Real I/O completes in issue order. See docs/decisions/2026-11-07-promises-generators-streams.md.

Evidence: `tests/compiler_contracts.rs` (`promise_jobs_generators_and_async_iteration_match_node_in_generated_php`)

## javascript-generators

Status: **supported**.

Imported JavaScript generators and async generators compile to PHP Generators behind the iterator protocol: yield, yield*, next/return/throw, and finally on early exit. for…of and for await…of follow the protocol and close the iterator when the loop breaks, returns or throws. Authored TypeScript still refuses generators and for await.

Evidence: `tests/compiler_contracts.rs` (`promise_jobs_generators_and_async_iteration_match_node_in_generated_php`)

## javascript-streams

Status: **supported**.

ReadableStream (start/pull/cancel, default reader, tee, async iteration), WritableStream and TransformStream, with pipeTo and pipeThrough, are pull-driven chunk queues over the job queue. Byte streams, BYOB readers, size() strategies and pipeTo signals are refused at runtime. SpacePress\JsReadableStream::fromResource wraps a PHP stream resource.

Evidence: `tests/compiler_contracts.rs` (`promise_jobs_generators_and_async_iteration_match_node_in_generated_php`)

## class-metaprogramming

Status: **refused**. Diagnostic: `F1101`.

Use concrete named classes with public fields and methods. See config-api.md for the supported surface.

Evidence: `tests/fixtures/reject-class`

## uninstalled-package

Status: **refused**. Diagnostic: `F1102`.

Install the package with your package manager. SpacePress reads supported local TypeScript/ESM sources; it does not install packages or execute JavaScript.

Evidence: `tests/fixtures/reject-uninstalled-package`

## installed-source-packages

Status: **supported**.

Locally installed source packages resolve through nearest node_modules: exact exports with import/default conditions, module entries, and supported main/index entries. Scoped packages and exact exported subpaths are supported. Static CommonJS runs once at build time: top-level `require("<literal>")` of relative files and CommonJS packages (require/default conditions), `module.exports = …` and `exports.name = …`, with named exports for ESM importers found like Node's cjs-module-lexer. Dynamic require, require inside functions, require of ES modules, require cycles, writes to module or exports inside functions, other module properties, implicit sloppy arguments, Node built-ins outside the supported set, export patterns, package aliases, declaration-only entries and package-target escapes are refused. Raw JavaScript uses checked runtime operations; TypeScript keeps static checking. Resolving a package does not establish compatibility with its host APIs or every export. Pinned npm probes compare selected real imports to Node.

Evidence: `src/loader.rs` (`installed_sources_follow_nearest_packages_exact_exports_and_relative_ts_imports`)

## unannotated-javascript

Status: **supported**.

Raw .js/.mjs/.cjs functions compile supported property access, calls, mutations and coercions through checked PHP dispatch. Missing values preserve undefined identity, invalid methods and null receivers throw TypeError, and TypeScript unknown still requires refinement. This supplies no Node/browser APIs, arbitrary prototypes, accessors, sparse arrays or custom iterators. The pinned npm matrix separately qualifies selected original library algorithms and combinations.

Evidence: `tests/compiler_contracts.rs` (`unannotated_javascript_uses_checked_value_operations_without_weakening_typescript_unknown`)

## javascript-symbols

Status: **supported**.

Imported JavaScript can create symbols with Symbol(description), Symbol.for and Symbol.keyFor, and read Symbol.iterator, Symbol.asyncIterator, Symbol.toStringTag and Symbol.hasInstance. typeof is "symbol", identity is per symbol and Symbol.for registers one symbol per key for the request. description, toString() and String(symbol) work; implicit string or number conversion throws TypeError. Plain objects hold symbol-keyed properties apart from string keys, so Object.keys, Object.entries, for...in and JSON.stringify skip them; object spread copies enumerable ones, and Object.hasOwn sees them. Object.defineProperty accepts data descriptors: symbol keys keep writable/enumerable/configurable, string keys accept only the ordinary all-true descriptor. `key in object` and `delete object[key]` accept symbol keys. Class instances, classes and class prototypes resolve symbol keys exactly through their class chain (see class-symbol-members). Native Web Crypto CryptoKey and Node KeyObject expose their inherited Symbol.toStringTag. Other built-in values may inherit well-known symbol methods SpacePress doesn't model, so reading, testing or writing a well-known symbol on them throws TypeError instead of guessing; other symbols on built-in values are absent.

Evidence: `tests/compiler_contracts.rs` (`symbols_and_weak_collections_match_node_in_imported_javascript`)

## class-symbol-members

Status: **supported**.

Imported JavaScript classes can declare methods with a computed symbol key (`[Symbol.for("k")](x) {}`, `static [sym]() {}`, generators and async included); the key is evaluated once when the class is defined. Imported JavaScript classes also support symbol-keyed instance fields. Fields are initialized in declaration order. `obj[sym](...)` and `C[sym](...)` call them with the receiver, subclasses inherit and override them, named `super.m()` calls work inside (computed `super[key]` does not), and reads give one function per class and key. `static [Symbol.hasInstance](value)` decides `value instanceof C` for C and every subclass that inherits it, and `Function.prototype[Symbol.hasInstance].call(C, value)` is the ordinary prototype-chain check. `C.prototype` is one object per class: `===`, `typeof`, `.constructor`, method reads and `key in C.prototype` (methods, accessors, `constructor` and Object.prototype names) behave as in JavaScript, and `Object.defineProperty(C.prototype, symbol, { value })` installs symbol-keyed data that instances inherit, both while the module is evaluated and inside handlers, so `symbol in instance` and `instance[symbol]` see it; a non-writable inherited symbol blocks assignment on instances. Writing, deleting, enumerating, spreading, serializing or cloning `C.prototype`, `Object.hasOwn(C.prototype, ...)`, string keys or accessor descriptors in `Object.defineProperty` on it, and reading an accessor through it throw TypeError. Typed TypeScript can use these classes through `instanceof` and `in`; see docs/decisions/2026-11-11-class-symbol-members.md.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## class-computed-string-key

Status: **refused**. Diagnostic: `F2001`.

A computed class method key must evaluate to a symbol. Name the method instead of computing a string key.

Evidence: `tests/fixtures/reject-class-computed-string-key`

## class-well-known-symbol-method

Status: **refused**. Diagnostic: `F4001`.

`Symbol.iterator`, `Symbol.asyncIterator` and `Symbol.toStringTag` class methods would change iteration and tagging protocols SpacePress's runtime doesn't route through classes. Name the method and call it explicitly. Only `static [Symbol.hasInstance]` is supported.

Evidence: `tests/fixtures/reject-class-well-known-symbol-method`

## typescript-class-symbol-method

Status: **refused**. Diagnostic: `F4001`.

Authored TypeScript has no symbol type yet, so its classes can't declare symbol-keyed methods or read `C.prototype`. Keep such classes in an imported JavaScript module and use them from TypeScript with `instanceof` and `in`.

Evidence: `tests/fixtures/reject-typescript-class-symbol-method`

## typescript-symbols

Status: **refused**. Diagnostic: `F4001`.

Authored TypeScript has no symbol type yet. Use a string key, or keep the symbol inside an imported JavaScript module. Symbol-keyed properties can't be created while the config is evaluated.

Evidence: `tests/fixtures/reject-typescript-symbol`

## javascript-weak-collections

Status: **supported**.

Imported JavaScript can use WeakMap (get, set, has, delete) and WeakSet (add, has, delete), built on PHP's native WeakMap. Keys must be objects or unregistered symbols; primitives, undefined and Symbol.for symbols throw TypeError as in JavaScript. A module-level new WeakMap() is one empty collection per request; entries given while the config is evaluated are refused, so populate it in code that runs in PHP. Authored TypeScript refuses WeakMap and WeakSet like Map.

Evidence: `tests/compiler_contracts.rs` (`symbols_and_weak_collections_match_node_in_imported_javascript`)

## javascript-request-module-state

Status: **supported**.

Imported JavaScript helpers can reassign their own unexported module bindings initialized with plain data or undefined. Helpers in the same PHP request share the binding. A fresh request starts from the build-time initializer. Queries, access rules and email templates reject a binding with reachable runtime assignments. A query can still read a stable snapshot when compiled code never reassigns the binding.

Evidence: `tests/compiler_contracts.rs` (`imported_javascript_module_bindings_are_request_local`)

## globalthis-detection

Status: **refused**. Diagnostic: `F4001`.

typeof globalThis, typeof globalThis.X and globalThis.X compared with undefined are resolved at compile time when X is one of SpacePress's globals (its JavaScript typeof) or a runtime SpacePress never provides (window, document, self, location, Bun, Deno, EdgeRuntime, DOMParser, WebSocketPair, XMLHttpRequest, importScripts, WorkerGlobalScope: undefined). typeof globalThis.navigator and typeof globalThis.process are "object" (host-platform). Host globals such as fetch, process, navigator, crypto, Buffer, atob and timers, and any other name, are refused at the read; call supported capabilities directly instead of detecting them. Calling an absent global is refused because it always throws.

Evidence: `tests/fixtures/reject-globalthis-host`

## erased-package-typescript

Status: **supported**.

TypeScript sources installed under node_modules compile like JavaScript: annotations, type declarations, type-only imports and re-exports, generics, overload and abstract signatures, `this` parameters, assertion signatures and type assertions are erased, not modelled. Runtime constructs keep the checked-JavaScript subset and its refusals; enums, namespaces, parameter properties and decorators are not erased. Values crossing into authored code are JavaScript values that need refinement, and authored code can't name a package type until declaration hydration lands.

Evidence: `tests/compiler_contracts.rs` (`installed_package_typescript_is_type_erased_like_javascript_and_matches_node`)

## bitwise-operators

Status: **supported**.

`&`, `|`, `^`, `~`, `<<`, `>>`, `>>>` and their compound assignments compile in typed code, imported JavaScript and configuration evaluation. Operands go through ToNumber, then ToInt32 (ToUint32 for the left side of `>>>`); shift counts use ToUint32 masked to five bits, so negative counts and counts of 32 or more wrap as in JavaScript. Results are signed 32-bit integers, except `>>>`, which is unsigned. NaN, the infinities and -0 become 0. Typed code requires number operands; imported JavaScript coerces strings, booleans, null, undefined and objects through their primitive value.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## in-operator

Status: **supported**.

`key in object` compiles in typed code, imported JavaScript and configuration evaluation. The key goes through ToPropertyKey after the key expression runs; own properties are checked first, then the value's fixed prototype chain: class methods and statics, the built-in prototype of arrays, arguments, functions, errors, regexes, Map, Set, Date and Math, then Object.prototype. Arrays are dense, so an index is present exactly when it is below the length. A primitive right side throws JavaScript's TypeError. `"key" in x` narrows object unions like TypeScript; members with an optional key stay on both branches, and `unknown` narrows to an object whose key reads stay checked. Configuration evaluation inspects plain objects, arrays and arguments, and refuses a primitive right side at build time.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## null-prototype-literals

Status: **supported**.

`{ __proto__: null, ... }` (a non-computed, non-shorthand `__proto__` key with the literal `null`) creates a null-prototype object in typed code, imported JavaScript and configuration evaluation, including tables built at module scope and captured by handlers. Reads of keys the object doesn't own are undefined, also for Object.prototype names such as constructor, toString and hasOwnProperty; `in` sees own keys only; calling an inherited method throws TypeError; string and number conversion throw TypeError (refused during configuration evaluation); `__proto__` and other Object.prototype names are ordinary own keys when written. Object.keys, for…in, spread and JSON.stringify behave as on an ordinary object with the same own keys, and a spread copy has the ordinary prototype. TypeScript's `__proto__: null` field is not part of the literal's type. `Object.getPrototypeOf` returns `null` for these objects in imported JavaScript at request time. `Object.create(null)` is available during configuration evaluation. SpacePress rejects `Object.setPrototypeOf`.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## commonjs-interop-helpers

Status: **supported**.

While a module is evaluated at build time (module top level, including CommonJS), TypeScript, esbuild and Babel interop helpers run as in Node: `Object.create(null)` and `Object.create(Object.prototype)`; `Object.defineProperty` on plain objects, `exports` and functions with `value`, `get`, `set`, `enumerable`, `writable` and `configurable` (returning the target, with JavaScript's defaults and redefinition rules); `Object.getOwnPropertyDescriptor` on objects, arrays, strings and functions; `Object.prototype.hasOwnProperty`, `propertyIsEnumerable` and `toString` through `.call`/`.apply`; module-level `this` as `module.exports`; and own properties on a function `module.exports`, including `const { name } = require(...)`. Getters run on each build-time read; non-enumerable properties are skipped by for-in, Object.keys, spread and rest. A value with a getter, setter or non-default attribute that reaches compiled code is refused (see reject-captured-getter); docs/decisions/2026-11-12-commonjs-interop-helpers.md.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## captured-property-attributes

Status: **refused**. Diagnostic: `F1002`.

Compiled code reads build-time objects as constants, so a getter, setter, or non-enumerable, read-only or non-configurable property made with Object.defineProperty at module level can't reach a handler yet. Assign the value as a plain property, or read it inside the function that runs in PHP.

Evidence: `tests/fixtures/reject-captured-getter`

## object-freeze

Status: **supported**.

Imported JavaScript can call Object.freeze at request time on ordinary and null-prototype objects. It returns the same object and protects its own string and symbol properties and prevents new properties, including writes from typed callers. Nested objects and spread copies remain mutable. A compatible descriptor can be reapplied and deleting a missing property succeeds. Primitives pass through. Other object kinds throw TypeError. Authored TypeScript calls and configuration evaluation are refused.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## object-create-prototype

Status: **refused**. Diagnostic: `F2001`.

Object.create is modeled for `null` and `Object.prototype` only, without the properties argument; use an object literal (or `{ __proto__: null }`) for other shapes.

Evidence: `tests/fixtures/reject-object-create-proto`

## boolean-function-value

Status: **supported**.

The global `Boolean` compiles as a call and as a function value in typed code, imported JavaScript and configuration evaluation: `.filter(Boolean)`, `.map(Boolean)`, `.some`/`.every`/`.find(Boolean)`, local and captured aliases, `globalThis.Boolean`, and arguments to user functions. Calls and the value both apply ToBoolean to the first argument and ignore the rest: 0, -0, NaN, "", null, undefined, false and 0n are false; every other value, including "0", "false", arrays, objects and functions, is true. The value is one shared function, so aliases compare equal to `Boolean`. `Boolean.name`, `Boolean.length` and `Boolean.prototype` are not supported.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## primitive-wrapper-objects

Status: **refused**. Diagnostic: `F4001`.

`new Boolean(x)`, `new String(x)` and `new Number(x)` create wrapper objects, which are always truthy and compare by identity; SpacePress has primitives only. Call `Boolean(x)`, `String(x)` or `Number(x)` without `new`. Configuration evaluation refuses them with the same message (F2001).

Evidence: `tests/fixtures/reject-new-boolean`

## prototype-literal-object

Status: **refused**. Diagnostic: `F1002`.

Only `__proto__: null` is supported. A `__proto__:` key with any other value would install a custom prototype, which SpacePress doesn't model; copy the shared properties with a spread instead, or use a computed ['__proto__'] key for an own data property.

Evidence: `tests/fixtures/reject-proto-object`

## prototype-literal-variable

Status: **refused**. Diagnostic: `F1002`.

`__proto__: someVar` is refused even when the variable holds null; write the literal `__proto__: null` for a null-prototype object, or spread the variable's properties for an ordinary one.

Evidence: `tests/fixtures/reject-proto-variable`

## delete-operator

Status: **supported**.

`delete obj.key`, `delete obj[key]` and `delete obj?.key` compile in typed code, imported JavaScript and configuration evaluation with strict-mode semantics. They return true, also for absent and inherited properties, and remove own object keys without reordering the rest. Non-configurable properties (array and string length, string indexes, regex lastIndex, class and function prototype, arguments callee, Math constants) throw JavaScript's TypeError; null and undefined receivers throw TypeError. Typed code may delete only optional properties and map entries, as TypeScript requires, so later reads stay sound; a property the closed type lacks is a missing-field error.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## delete-required-property

Status: **refused**. Diagnostic: `F4001`.

TypeScript allows `delete` only on optional properties. Declare the property optional (`key?: T`) or build a new object without it.

Evidence: `tests/fixtures/reject-delete-required`

## delete-array-element

Status: **refused**. Diagnostic: `F4001`.

SpacePress arrays are dense, and deleting an element leaves a hole that keeps the length. Use `splice(index, 1)` to remove it, or assign `undefined` to keep the length. Imported JavaScript throws RangeError at runtime instead.

Evidence: `tests/fixtures/reject-delete-array-element`

## do-while-and-labels

Status: **supported**.

`do…while` runs its body before the first test; `continue` goes to the test. Labeled loops, switches and blocks compile with `break label` and `continue label` in typed code, imported JavaScript and configuration evaluation, through nested loops, switches and labeled blocks. Labeled function declarations are refused, as in strict mode.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## destructuring-assignment

Status: **supported**.

Array and object patterns on the left of `=` assign existing variables, object fields and array elements, including elisions, defaults, rest elements, nested patterns and computed keys. The right side is evaluated once and is the expression's value. Each leaf runs in JavaScript order: computed key, target reference, read, default (only for undefined), write. Typed targets must accept the value, so a missing optional field needs a default or an optional target; computed keys need an open map or a literal key. Compound destructuring assignment does not exist in JavaScript.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## typed-for-await

Status: **supported**.

In authored TypeScript, `for await` runs over arrays, tuples and strings whose elements are plain values or SpacePress's own promises, which the blocking model settles exactly. Async iterables, generators and values from imported JavaScript need the job queue and are refused there; imported JavaScript runs every `for await` through it.

Evidence: `tests/compiler_contracts.rs` (`typed_for_await_accepts_only_settled_sync_iterables`)

## for-await-promise-literal

Status: **refused**. Diagnostic: `F4001`.

`for await` awaits each element as the loop reaches it, but SpacePress's blocking calls would all run before the loop starts. Await each call where it is written: `for (const v of [await a(), await b()])`.

Evidence: `tests/fixtures/reject-for-await-promise-literal`

## for-await-class-instance

Status: **refused**. Diagnostic: `F4001`.

`for await` adopts an instance with a `then` method as a promise, which needs the job queue. Use `for (const v of items)`, or call the method explicitly.

Evidence: `tests/fixtures/reject-for-await-class-instance`

## tagged-templates

Status: **supported**.

tag`…${x}…` calls the tag with the call site's strings array, then the substitutions, in typed code and imported JavaScript. The strings array has a `raw` property with the source text, cooked strings are undefined where an escape is invalid, each call site keeps one array across calls, and both arrays are frozen. String.raw is supported, including its object form in imported JavaScript. Configuration evaluation refuses tagged templates; call the tag inside a handler.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## bigint

Status: **supported**.

BigInt literals, the `bigint` type, BigInt(), BigInt.asIntN/asUintN, Number(b), String(b) and b.toString(radix) compile in typed code and imported JavaScript with ECMAScript semantics, in pure PHP (SpacePress\JsBigInt, no GMP or bcmath). Arithmetic is exact, division truncates, bitwise operators and shifts act on infinite two's complement, comparisons and loose equality compare mathematically across BigInt, number and numeric strings. Mixing BigInt and number in arithmetic, `>>>`, unary `+`, JSON serialization and Math functions throw JavaScript's TypeError; typed code refuses a static mix at the source. Configuration evaluation refuses BigInt. tests/php/bigint_test.php checks 8,800 Node-computed results.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## binary-data

Status: **supported**.

Imported JavaScript compiles ArrayBuffer, the integer and float typed arrays, DataView, TextEncoder, TextDecoder (UTF-8 only, fatal and ignoreBOM), Blob, File, atob and btoa through checked runtime dispatch. Views share one buffer: subarray and buffer-offset views write through, slice copies. Element writes use the ECMAScript conversions (ToUint8 wraparound, Uint8Clamped round-half-even, Int32 modulo), and integer elements are little-endian. Invalid UTF-8 decodes with WHATWG maximal-subpart replacement. Blob.stream() is a ReadableStream of Uint8Array chunks, one per non-empty part as in Node. Module-scope byte constructions with plain-data arguments are rebuilt once per request. JSON.stringify of a typed array is an object of indexes; action and ability results that contain bytes throw a TypeError with a text fix, because JSON has no byte type. Typed TypeScript may use ArrayBuffer, Uint8Array, TextEncoder, TextDecoder and Buffer as JavaScript values (see node-modules); the other byte globals, TextDecoder streaming and FileReader are refused there. See docs/decisions/2026-11-07-binary-data.md.

Evidence: `tests/compiler_contracts.rs` (`binary_data_matches_node_through_generated_php`)

## shared-memory

Status: **refused**. Diagnostic: `F4001`.

PHP requests share no memory between threads, so SharedArrayBuffer and Atomics have no meaning. Use ArrayBuffer. BigInt64Array and BigUint64Array are refused the same way; use DataView getUint32/setUint32 pairs.

Evidence: `tests/fixtures/reject-shared-array-buffer`

## build-time-clock

Status: **refused**. Diagnostic: `F2101`.

Use the clock in a handler or timestamp().defaultNow(). Configuration evaluation stays pure.

Evidence: `tests/fixtures/reject-build-time-clock`

## access-database-query

Status: **refused**. Diagnostic: `F4101`.

Access rules may run read-only `db.query.*` and `db.globals.*.get()` lookups, but writes belong in a hook or action.

Evidence: `tests/fixtures/reject-access-query`

## field-ui-width

Status: **refused**. Diagnostic: `F3101`.

Use an integer percentage from 1 to 100 for .ui({ width }).

Evidence: `tests/fixtures/reject-field-ui`

## undefined-as-null

Status: **divergence**.

Explicit undefined preserves typeof, coercion and JSON omission in compiled PHP. Some statically typed missing reads and annotation-only undefined/void still normalize to null; raw imported JavaScript uses a distinct undefined sentinel. The differential oracle normalizes final undefined results explicitly.

Evidence: `tests/compiler_contracts.rs` (`documented_runtime_differences_are_measured_in_evaluation_and_compiled_php`)

## unicode-codepoint-indexing

Status: **divergence**.

Configuration evaluation and compiled PHP index and slice strings in UTF-16 code units, like JS. A result that would split a surrogate pair is refused at build time or throws a RangeError at runtime, because UTF-8 cannot represent a lone surrogate. Diagnostic columns also count UTF-16 code units.

Evidence: `tests/compiler_contracts.rs` (`documented_runtime_differences_are_measured_in_evaluation_and_compiled_php`)

## uri-encoding

Status: **supported**.

encodeURI and encodeURIComponent accept one string in configuration and handlers. Component punctuation is preserved; whole-URI delimiters are preserved only by encodeURI. Values must be valid Unicode scalar strings.

Evidence: `tests/compiler_contracts.rs` (`uri_vectors_agree_in_node_pure_evaluation_and_generated_php`)

## field-presentation

Status: **supported**.

Field .ui() metadata survives nested schema emission and schema description and maps to native SCF. It does not affect data paths, validation or access.

Evidence: `tests/compiler_contracts.rs` (`nested_presentation_reaches_scf_and_public_schema_without_storage_migrations`)

## finite-type-algebra

Status: **supported**.

Finite object interface inheritance and intersections, generic aliases/interfaces with constraints and defaults, finite keyof/indexed access and dynamic key reads, mapped types and selected utility/conditional types retain literal and optional boundaries. Concrete aliases also preserve class identity, typed fields/constructor parameter properties and method results while generated clients erase methods at the wire boundary. See runtime-contract.md (TypeScript type normalization) for the supported domains and refusals; the strict type-semantics fixture also checks generated-client boundaries and native/WASM parity.

Evidence: `tests/compiler.rs` (`compiled_php_matches_node_on_every_differential_case`)

## declared-type-predicates

Status: **supported**.

Synchronous concrete helpers and inline callbacks can return named-parameter type predicates. The target must be a subtype of the parameter and the body must return booleans. Calls narrow their checked argument on the true branch; filter, find and findLast narrow elements when their first callback parameter is refined. Function aliases preserve predicates; map produces booleans. As in TypeScript, the authored predicate declares the refinement; the compiler does not prove nested runtime checks. Assertions, this predicates and predicate function-type annotations are refused. Direct Boolean callbacks retain JavaScript truthiness. Required tuple destructuring positions retain their declared types; array positions may be undefined, and mutation widens tuple read views. The type-semantics fixture checks native/WASM emission and strict client types.

Evidence: `tests/compiler.rs` (`compiled_php_matches_node_on_every_differential_case`)

## finite-key-validation

Status: **refused**. Diagnostic: `F4001`.

A finite keyof is a literal union, not string.

Evidence: `tests/fixtures/reject-type-keyof`

## generic-constraint-validation

Status: **refused**. Diagnostic: `F4001`.

Generic arguments must satisfy their declared structural constraints.

Evidence: `tests/fixtures/reject-type-constraint`

## generic-required-argument

Status: **refused**. Diagnostic: `F4001`.

Provide every required argument; missing arguments never widen to unknown.

Evidence: `tests/fixtures/reject-type-arity`

## indexed-union-missing-key

Status: **refused**. Diagnostic: `F4001`.

An indexed key must exist in every member of an object union.

Evidence: `tests/fixtures/reject-type-index`

## open-keyof

Status: **refused**. Diagnostic: `F4001`.

Use an explicit string key type for open maps. Array/prototype and symbol key spaces are not modeled.

Evidence: `tests/fixtures/reject-type-open-keyof`

## recursive-type-expansion

Status: **refused**. Diagnostic: `F4001`.

Recursive types are refused by bounded expansion; type operations also have a step and finite-key budget.

Evidence: `tests/fixtures/reject-type-recursion`

## runtime-generic-functions

Status: **refused**. Diagnostic: `F4001`.

Use generic aliases with concrete PHP-reachable function signatures. There is no generic runtime specialization.

Evidence: `tests/fixtures/reject-type-runtime-generic`

## finite-record-presence

Status: **refused**. Diagnostic: `F4001`.

Record with finite string keys requires every declared key; it is not an open string map.

Evidence: `tests/fixtures/reject-type-record-keys`

## boxed-structural-conditional

Status: **refused**. Diagnostic: `F4001`.

Conditional matching of primitive/array prototype properties is refused; use concrete scalar, array or finite object comparisons.

Evidence: `tests/fixtures/reject-type-structural-predicate`

## type-declaration-merging

Status: **refused**. Diagnostic: `F4001`.

Combine interface declarations explicitly or use interface extends. Repeated declarations never silently replace earlier fields.

Evidence: `tests/fixtures/reject-type-merging`

## conditional-check-provenance

Status: **refused**. Diagnostic: `F4001`.

Use direct type parameters for distributive checks, or tuple-wrap alias/type-operation checks to make non-distributivity explicit. Alias reduction can otherwise change TypeScript distributivity before instantiation.

Evidence: `tests/fixtures/reject-type-conditional-alias`

## mapped-key-provenance

Status: **refused**. Diagnostic: `F4001`.

Use direct keyof T, a direct key parameter constrained by keyof T, or literal key domains. Aliased or reduced mapped key expressions (including Keys<T>, Identity<K> and keyof T | never) are refused before shape emission because reduction can change optional presence. Aliased or reduced key-parameter constraints are also refused.

Evidence: `tests/fixtures/reject-type-mapped-provenance`

## scalar-typeof-guards

Status: **supported**.

Equality and inequality comparisons of typeof with number, string or boolean narrow unknown values and known scalar unions, including reversed operand order, property paths, conjunctions and early returns. False branches remove matching known union members; the complement of unknown remains unknown. Object, function, symbol, bigint and undefined guard domains are not added. The type-semantics fixture checks identical native/WASM output and strict generated-client types.

Evidence: `tests/compiler.rs` (`compiled_php_matches_node_on_every_differential_case`)

## numeric-finiteness

Status: **supported**.

Global isFinite accepts zero or one argument and applies numeric coercion; Number.isFinite checks numbers without coercion. Number.isFinite is available as a stable function value, including local and captured aliases and feature detection. The differential numeric owner compares NaN, infinities, numbers, strings, null, booleans and arrays in pure configuration evaluation and PHP. Missing reads, built-in results and explicit undefined preserve their identity separately from null.

Evidence: `tests/compiler.rs` (`compiled_php_matches_node_on_every_differential_case`)

## map-set-collections

Status: **supported**.

Typed `Map<K, V>`, `Set<T>`, `ReadonlyMap` and `ReadonlySet` compile to `SpacePress\JsMap`/`SpacePress\JsSet`: insertion order, SameValueZero keys (NaN equals NaN, -0 is +0), object keys by identity, and O(1) lookup. get/set/has/delete/clear/size/forEach, keys/values/entries, for...of, spread, Array.from and array-pattern destructuring follow JavaScript's live iteration: entries added during iteration are visited, deleted ones are skipped. An empty `new Map()`/`new Set()` needs type arguments. Module-level `new Map(entries)`/`new Set(values)` of static data are built once during configuration evaluation, which can read them with has/get/size but not mutate them, and compiled code captures one shared collection per request. Type arguments are invariant, because both collections are mutable. Calling `next()` on an iterator by hand is refused in typed code but supported in checked JavaScript, which also covers array keys/values/entries. Set algebra methods and Map getOrInsert are refused.

Evidence: `tests/compiler.rs` (`compiled_php_matches_node_on_every_differential_case`)

## whatwg-url

Status: **supported**.

`URL` and `URLSearchParams` follow the WHATWG URL Standard through the bundled rowbot/url 4.2.1 parser (MIT), not PHP's parse_url. All 886 cases in web-platform-tests urltestdata.json (pinned revision, see tests/differential/URL-WPT-NOTICE.txt) produce WPT's expected href and components, and invalid input throws TypeError. Node 22 passes 879 of them; it lags the standard on seven newer cases. URLSearchParams and setter results match Node byte for byte. Supported: construction with a base, URL.parse and URL.canParse, component getters and setters, searchParams live-linked to its URL, toString/toJSON and JSON.stringify, and URLSearchParams from a string, [name, value] pairs or a record, with get/getAll/has/append/set/delete/sort/size/forEach/keys/values/entries and for...of. Refused: URL.createObjectURL/revokeObjectURL, and instanceof URL, because instanceof works only with named SpacePress classes.

Evidence: `tests/compiler_contracts.rs` (`url_vectors_agree_in_node_and_generated_php`)

## abort-signals-and-timers

Status: **supported**.

`AbortController`, `AbortSignal` (aborted, reason, throwIfAborted, onabort, add/removeEventListener for "abort" with { once }), `AbortSignal.abort`, `AbortSignal.any` and `AbortSignal.timeout` follow the DOM standard. PHP has no event loop, so `abort()` dispatches synchronously in registration order, as Node does. `setTimeout`/`clearTimeout` create `SpacePress\Timers` entries that run only while the request waits: the promise job loop calls `Timers::runNext()` once microtasks are empty. That makes a timeout an observation at the next await, never an interruption mid-statement. Waiting is capped by the request budget (`SP_TIMER_BUDGET_MS`, default 30000, and the remaining max_execution_time), and with SP_NOW pinned it advances a virtual clock. A user setTimeout still pending when the handler returns is a runtime Error naming its creation site, because in Node it would fire after the response. A non-Error abort reason, dispatchEvent and listener options other than once are refused. Nested AbortSignal.any folds to its root sources, and a throwing listener doesn't stop dispatch: the error is rethrown once every listener has run, where Node would report it as uncaught. Plugins record timers in the capability lock (`timers`). The differential cases in tests/differential/cases.ts (jsAbort, typedAbort, jsTimers) compare abort ordering, backoff sleeps and timer/microtask interleaving with Node.

Evidence: `tests/compiler_contracts.rs` (`timers_run_only_while_the_request_waits_and_refuse_to_outlive_the_handler`)

## builtin-overloads

Status: **supported**.

src/builtins.rs owns JavaScript built-in overloads, arity and phase support. Unsupported arguments are refused at the call site; runtime-only dynamic receivers throw a TypeError. Captured and runtime vectors compare UTF-16 ordering, replacement substitution, ECMAScript whitespace, modulo radix conversion and signed-zero rounding to Node. Positioned includes/startsWith/endsWith are refused in typed code and configuration evaluation; checked imported JavaScript implements those positions. Callback thisArg and nondecimal numeric toString are refused. Object.freeze works on plain objects and primitives in imported JavaScript at request time. JSON parsing/serialization and Error construction are runtime-only; configuration evaluation refuses them. Custom object and function coercion are refused during configuration evaluation; handlers use the checked runtime conversion path. parseInt supports correctly rounded large values in base 10 and power-of-two bases; other radices require safe integer results. Database builders, configuration/schema factories and column modifiers share the source arity contract. Build-time function-coercion refusals include extracted methods; typed replacement callbacks preserve undefined captures and receive named groups. Captured explicit undefined remains distinct from null in both language modes. Dynamic method values use the shared built-in contract. Unknown built-in properties are refused during configuration evaluation. Powers accept safe integer results, integral binary scaling, squares, square roots and IEEE special values; other powers are refused at source or explicitly at runtime. Prototype setter literals other than `__proto__: null` are refused; computed __proto__ data properties remain supported. Extracted method calls are refused during configuration evaluation. Database writes require static collection references. Configuration for-of and destructuring use live iterators. Addition uses default primitive conversion. Sorting keeps undefined last and excludes it from comparators. JSON schemas must accept serialized values, and custom toJSON callbacks are refused. Typed Dates require explicit toISOString/toJSON before JSON.stringify or action returns. Imported JavaScript for-of uses live iterators. Ignore-case regexes require literal ASCII source and ASCII input in both modes; non-ASCII folding and encoded character escapes are refused. RegExp source and string conversion escape delimiters and line terminators. Regex split on astral text requires the u flag. Astral pattern literals and surrogate escapes also require u, even for ASCII/BMP subjects. Lone surrogate escapes in classes are refused; valid surrogate pairs and braced scalar escapes remain supported in Unicode mode. Typed invalid-Date toJSON returns null. Generated undefined defaults become null at the storage boundary. Object overwrites preserve key order. Stored JSON defaults omit undefined object properties and normalize undefined array slots to null. Numeric string conversion uses ECMAScript shortest ties-to-even formatting. Nullish narrowing retains undefined. Cyclic array string conversion omits recursive visits. Dynamic array/arguments prototype writes are refused. Typed Date string coercion requires explicit formatting. Function call/apply property values use the function contract; unmodeled function metadata/bind reads and function string conversion are refused. Optional Error/RegExp reads preserve undefined. Date construction runs default-hint object coercion. Typed Date addition/concat requires explicit formatting. Typed and imported Dates share JsDate identity and numeric primitive conversion; timestamp/date storage and filters convert explicitly. Date JSON schemas must describe their serialized text/null form. Non-ISO Date syntax receives a source diagnostic for literals and an explicit runtime refusal for computed values. Negative-zero expanded Date years are refused. Cross-family borrowed methods are refused. Unary minus performs ToNumber, and parsed JSON retains negative zero. Missing indexed and optional-property logical assignment operands retain undefined in runtime narrowing and serialized client types. Regex source escaping uses explicit UTF-8 regardless of ambient PHP multibyte settings. Configuration refuses extracted built-in method values, including identity comparisons; direct and computed receiver calls remain supported. JSON negative-zero preservation leaves exponent signs intact. Non-Unicode regex classes support digit/underscore control escapes. Runtime hasIndices and unicodeSets are false because d/v flags are refused. Runtime Error messages are own nonenumerable properties only when a defined message is supplied; name is inherited. Configuration refuses restricted arguments access instead of fabricating native Error descriptors. Error stack is the Name: message header without frames. Captured arrays and objects retain one identity across typed and imported JavaScript. Capturing lookbehind is refused because JavaScript matches captures backward. Quantified noncapturing groups require a provably nonempty body; nullable groups are refused because regex engines choose different empty iterations. JavaScript-invalid regex literals receive syntax diagnostics before lowering. Runtime constructors refuse unsupported quantifier chains. Legacy class identity escapes preserve subsequent members. Undefined becomes null at schema-shaped storage boundaries, while required fields still reject null. Unicode regex property escapes are refused because PCRE and JavaScript use different Unicode databases; use explicit character classes. Character-class escapes next to unescaped hyphens are refused; escape literal hyphens. Date strings accept ISO syntax without space/compact-offset extensions, and time requires a complete date. Typed flat accepts depths 0 and 1 (null selects 0; undefined defaults to 1), with depth-specific element inference; checked imported JavaScript supports computed depths. Configuration typeof classifies Math, JSON, console and globalThis as objects; typeof navigator and typeof process are "object"; host-dependent require/crypto detection is refused. Lexical for headers retain per-iteration bindings during configuration evaluation. Runtime closures must be created after the lexical bindings they capture are initialized; forward captures are refused instead of resolving an outer binding. The exception is a closure that is its own binding's whole initializer (self-referencing-bindings). Named callbacks may omit only parameters that accept undefined; null does not allow omission. Lexical reads and assignments before initialization refuse at source in configuration and handlers, including for/of/in source expressions; parameter defaults cannot consume a later uninitialized parameter. Error cause options are refused whether cause is own data or an inherited class method. Captured closures use closure-object identity rather than function syntax for helper/type/wrapper caches, preserving distinct factory environments. Reassigning a named exported binding is refused at the write, preventing stale import snapshots while retaining stable let/var export aliases. This includes export aliases and named default exports. Const object identity and default-export expression snapshots retain JavaScript behavior. Lexical declarations directly under switch cases require explicit braces; shared switch lexical environments are refused. Checked JavaScript class-method reads return one function per class and member; call/apply supply the receiver. Typed array calls require native methods: own overrides installed by JavaScript receive an explicit runtime refusal before arguments run; checked JavaScript retains override dispatch. Runtime for-in snapshots keys and skips deleted properties. For-of lexical destructuring bindings are predeclared in each iteration before defaults run; earlier initialized bindings remain available. Configuration evaluation shares the handler refusal of destructured var loops. Computed data-method calls retain their receiver and resolve the callee before arguments.

Evidence: `tests/compiler_contracts.rs` (`builtin_vectors_agree_in_evaluation_generated_php_and_node`)

## array-sort

Status: **supported**.

`Array.prototype.sort` and `toSorted` match Node in typed code, checked imported JavaScript and configuration evaluation. With no comparator, elements compare by the UTF-16 code units of their string forms, so `[10, 9, 1]` sorts to `[1, 10, 9]` and astral characters sort before U+E000..U+FFFF. Any comparator function is accepted, including inconsistent ones such as `(a, b) => a.key < b.key ? -1 : 1`; its result converts with ToNumber and NaN counts as 0. Undefined elements go last and never reach the comparator. Both the runtime and the evaluator run V8's TimSort step for step, so the comparator receives Node's pairs in Node's order and effectful comparators see the same calls. `sort` returns the same array and writes it only after sorting succeeds; `toSorted` returns a new array. A non-function comparator throws TypeError at run time, including a PHP callable name such as "strcmp" passed through a cast. A generator comparator sorts as Node does in compiled code and is refused during configuration evaluation (generator-comparator-build-time). Configuration evaluation refuses objects with custom toString/valueOf in default sorting, as it does for every custom coercion. Arrays are dense, so holes do not occur. Evidence: tests/differential/language/sort.ts and sort-helpers.mjs.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## generator-comparator-build-time

Status: **refused**. Diagnostic: `F2001`.

A generator function returns a generator object, which ToNumber turns into NaN, so as a comparator it leaves the order unchanged. Configuration evaluation runs a generator's body as a plain call and would see its return value instead, so it refuses a generator comparator at the sort. Compiled handlers and imported JavaScript run it as Node does.

Evidence: `tests/fixtures/reject-generator-comparator`

## symbol-comparator-result-build-time

Status: **refused**. Diagnostic: `F2001`.

A comparator result converts with ToNumber, and a symbol can't, so Node throws a TypeError. Configuration evaluation refuses the sort at the call; compiled handlers and imported JavaScript throw the TypeError.

Evidence: `tests/fixtures/reject-symbol-comparator`

## locale-collation

Status: **refused**. Diagnostic: `F4001`.

Locale collation depends on the host and cannot be reproduced deterministically. localeCompare is refused in configuration and typed handlers; checked imported JavaScript throws TypeError. Use < or > for deterministic UTF-16 ordering. No byte-order substitute is exposed under the localeCompare name.

Evidence: `tests/fixtures/reject-locale-compare`

## object-reflect-runtime

Status: **supported**.

Imported JavaScript runs Object.assign(target, ...sources) on an object or array target (own enumerable string keys, then symbols, null and undefined sources skipped, TypeError on a null target), Reflect.ownKeys on plain objects and arrays (integer keys ascending, then strings in insertion order, then symbols; arrays add length), and Object.prototype.toString.call(x) at request time. Object.getPrototypeOf returns stable prototype identities for ordinary objects, compiled class instances and their prototypes. A null-prototype object and Object.prototype each return null. Arrays, unmodeled built-in objects and primitives raise TypeError. Evidence: tests/differential/language/object-reflect.ts. Typed code keeps Object.assign at build time only.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## function-bind

Status: **supported**.

Imported JavaScript can read Set.prototype.has as a function value and bind it to a Set. The bound function prepends bound arguments and preserves its receiver through call and apply. Binding any other function throws TypeError.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## subtle-digest

Status: **supported**.

Handlers compile crypto.subtle.digest(algorithm, data): SHA-1, SHA-256, SHA-384 and SHA-512 by name in any case or as { name }, over an ArrayBuffer, typed array or DataView, resolving to an ArrayBuffer; an unknown algorithm rejects with NotSupportedError and non-binary data with TypeError. Evidence: tests/differential/language/subtle-digest.ts.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## host-platform

Status: **supported**.

typeof navigator and typeof process, also through globalThis., are the constant "object" in compiled code and in the build-time evaluator. navigator.platform and process.platform (and navigator?.platform, process?.platform) are strings read when PHP runs, from SpacePress\Host, with Node's names: process.platform is win32, darwin, sunos or the lower-cased PHP_OS (linux, freebsd, aix), and navigator.platform follows Node's rule over platform and CPU architecture (Win32, MacIntel, Linux x86_64, Linux arm64, FreeBSD amd64, AIX). They are never decided on the build machine. picomatch 4.0.7's isWindows compiles unchanged. Evidence: tests/differential/language/host-platform.ts; the mapping for every OS is tests/php/host_test.php. See docs/decisions/2026-11-14-host-platform-detection.md.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## string-from-char-code

Status: **supported**.

String.fromCharCode(...codes) (each ToUint16, one UTF-16 code unit, so surrogate pairs combine) and String.fromCodePoint(...points) (RangeError outside 0..0x10FFFF or for a fraction) compile in typed TypeScript, imported JavaScript and configuration evaluation. Evidence: tests/differential/language/char-codes.ts.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## lone-surrogate-char-code

Status: **refused**. Diagnostic: `F2001`.

Strings are stored as UTF-8, which has no lone surrogates. Pair each high surrogate with a low one, or build the character with String.fromCodePoint. At run time the same call throws a RangeError.

Evidence: `tests/fixtures/reject-lone-surrogate-char-code`

## builtin-instanceof

Status: **supported**.

In imported JavaScript, `value instanceof C` answers from the runtime class when C is RegExp, Map, Set, WeakMap, WeakSet, Date, URL, URLSearchParams, AbortController, AbortSignal, Promise or a stream class. None of these can be subclassed in compiled code, so the check is exact. Evidence: tests/differential/language/builtin-instanceof.ts.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## optional-chains

Status: **supported**.

Optional chains support guarded property/index steps and single optional method calls. In imported JavaScript, optional calls `f?.()`, `o.m?.()` and `o[k]?.()` read the callee once (keeping its receiver) and skip the call and its arguments when it is null or undefined (tests/differential/language/optional-calls.ts). A non-optional continuation after a short-circuiting link is refused at source; guard each nullable step explicitly. Parenthesized chain boundaries retain ordinary property access and call behavior.

Evidence: `tests/compiler_contracts.rs` (`optional_chains_refuse_unguarded_continuations_at_source`)

## optional-call-typed

Status: **refused**. Diagnostic: `F4001`.

Optional calls compile in imported JavaScript. In typed TypeScript, check the function first: `if (f) f(...)`.

Evidence: `tests/fixtures/reject-optional-call-typed`

## parameter-default-scope

Status: **supported**.

Defaults may reference earlier parameters. Closure defaults require a function body without new bindings and cannot refer to the current/later parameter. Classes and nested function creation in defaults are refused. These source diagnostics also cover nested destructuring defaults, preserving parameter initialization and closure scope.

Evidence: `tests/compiler_contracts.rs` (`parameter_default_scope_limits_are_located_refusals`)

## undefined-bindings

Status: **supported**.

undefined denotes the built-in missing value. Runtime bindings named undefined are refused at source, including function/class names, parameters, local declarations, imports, catch variables, loop variables and rest/destructuring bindings. Use a different local name.

Evidence: `tests/compiler_contracts.rs` (`undefined_bindings_are_located_refusals_in_all_runtime_binding_forms`)

## wordpress-ability-unknown

Status: **refused**. Diagnostic: `F4001`.

abilities.call from "spacepress/server/wp" names an ability the build can type: one of the app's own (collections, actions, globals) or one locked in sp/_generated/abilities.json by `spacepress abilities pull --site <url>`. Any other name is refused with the closest known name; pull and commit the lock to call another plugin's ability.

Evidence: `tests/fixtures/reject-ability-unknown`

## wordpress-ability-input

Status: **refused**. Diagnostic: `F4001`.

An ability's input is checked against the TypeScript type generated from its input JSON Schema (enums, required properties, closed objects). WordPress validates the same schema again at run time; a mismatch the build can see never ships.

Evidence: `tests/fixtures/reject-ability-input`

## wordpress-ability-name

Status: **refused**. Diagnostic: `F4001`.

The ability name must be written in place so the build can type the input and result and record which abilities the app uses. Branch between literal calls when the ability depends on data.

Evidence: `tests/fixtures/reject-ability-name`

## wordpress-ability-call

Status: **supported**.

abilities.call("vendor/name", input) compiles to SpacePress\Wp\Abilities\Call::run, which runs core's WP_Ability::execute() for the current WordPress user. The app's own abilities are typed from the schema without a pull; others from sp/_generated/abilities.json, which build and check read without touching the network. sp/_generated/db.d.ts carries the same types for the editor.

Evidence: `tests/compiler_contracts.rs` (`wordpress_abilities_are_typed_from_the_lock_and_the_schema`)

## wordpress-hook-unknown

Status: **refused**. Diagnostic: `F3001`.

A sp/wp-hooks/ file or directory is named after a hook in the pinned catalog (src/wordpress/catalog.json, generated by scripts/wordpress-catalog.py from core's docblocks). Any other name is refused with the closest catalog hook, because an untyped hook would pass PHP values the compiler cannot check.

Evidence: `tests/fixtures/reject-wp-hook-unknown`

## wordpress-hook-filter-return

Status: **refused**. Diagnostic: `F4001`.

A filter handler returns the filtered value: its first argument's type, from the catalog. Returning another type would hand WordPress a value its later callbacks do not expect.

Evidence: `tests/fixtures/reject-wp-hook-filter-return`

## wordpress-hook-no-default

Status: **refused**. Diagnostic: `F3001`.

Each sp/wp-hooks/ file default-exports one handler and may export an integer `priority`. Other exports are refused; share code through an ordinary imported module.

Evidence: `tests/fixtures/reject-wp-hook-no-default`

## wordpress-hook-file

Status: **refused**. Diagnostic: `F1003`.

sp/wp-hooks/ holds only .ts handler files (directly, or one directory deep named after the hook). Anything else is refused at its path instead of being skipped, so a handler never silently fails to register.

Evidence: `tests/fixtures/reject-wp-hook-file`

## wordpress-hooks

Status: **supported**.

sp/wp-hooks/<hook>.ts and sp/wp-hooks/<hook>/*.ts handlers compile to PHP functions typed from the catalog and register with add_filter/add_action in the app plugin; one hook's files run in file-name order at priority 10 unless a file exports `priority`.

Evidence: `tests/compiler_contracts.rs` (`wp_hooks_register_in_file_order_with_their_priorities`)

## wordpress-function-unknown

Status: **refused**. Diagnostic: `F2001`.

"spacepress/server/wp" exports the catalog's WordPress functions only: each is admitted when its PHP signature maps soundly (no by-reference parameters, no echoing template tags, no reliance on request globals). Anything else is refused at the import with the list of admitted functions. Template tags such as the_title echo; use their get_ form (get_the_title, once admitted) or a wp-hooks/ filter.

Evidence: `tests/fixtures/reject-wp-function-unknown`

## wordpress-function-argument

Status: **refused**. Diagnostic: `F4001`.

WordPress function arguments are checked against the catalog's types, from the pinned php-stubs/wordpress-stubs signatures and phpdoc, narrowed where a PHP parameter accepts several shapes (get_post takes a post id).

Evidence: `tests/fixtures/reject-wp-function-argument`

## wordpress-functions

Status: **supported**.

Allowlisted WordPress functions compile to SpacePress\Wp\Functions::call(name, [args]): a direct PHP call through the value conversions. WP_Post and WP_User results become the same read-only views hook arguments are, and a WP_Error result throws an HttpError with its own status (422 when it has none). A function that answers "or false" (get_userdata: WP_User | false, get_permalink: string | false) is narrowed by `=== false`, `!== false` or truthiness, and stays narrowed across the calls that follow, as a null check does.

Evidence: `tests/compiler_contracts.rs` (`wordpress_functions_run_as_the_signed_in_user`)

## wordpress-protected-option

Status: **refused**. Diagnostic: `F4301`.

get_option, update_option and delete_option refuse WordPress's site settings that load code, move sign-in or change roles (active_plugins, template, stylesheet, siteurl, home, admin_email, users_can_register, default_role, {prefix}user_roles, cron, upload paths, jetpack_* and the others in runtime/SpacePress/Wp/guard.json), SpacePress's own sp_* options and transients; options whose names hold secrets (salts, tokens, passwords, jetpack_private_options) can't be read either. A literal name is refused here; a name built at runtime is refused by SpacePress\Wp\Guard with 403 protected_option. Names compare case-insensitively, and a name outside printable ASCII is refused. wp_insert_post takes post, page or another plugin's public post type only. Keep app settings in a global, a table or an option name of the app's own.

Evidence: `tests/fixtures/reject-wp-protected-option`

## plugin-narrowed-write

Status: **refused**. Diagnostic: `F4201`.

A plugin's capabilities are inferred from its compiled code, including writes made by helpers it passes a row to. The committed sp/_generated/plugins.lock.json is the grant: when the owner narrows an entry and the package source is unchanged, code beyond the entry is refused at the call that needs it. Remove the call or add the value to the entry.

Evidence: `tests/fixtures/reject-plugin-write`

## plugin-static-host

Status: **refused**. Diagnostic: `F4201`.

A fetch URL with a written https://host/ prefix (string, template or concatenation) is checked against the plugin's locked hosts at build time. A URL built at runtime is recorded as * and checked against the locked hosts on every request and redirect hop.

Evidence: `tests/fixtures/reject-plugin-http`

## plugin-cross-import

Status: **refused**. Diagnostic: `F1201`.

A plugin package imports its own modules, "spacepress" and ordinary npm packages, compiled under its own grant. It can't import the app's modules or another registered plugin's package; its compiled helpers, captured data and class state are namespaced per plugin.

Evidence: `tests/fixtures/reject-plugin-isolation`

## plugin-app-kinds

Status: **refused**. Diagnostic: `F1201`.

A plugin can't import "spacepress/server/db": the app's kinds are app values, which a plugin receives only through its options, so its lock grant names exactly what the app handed it.

Evidence: `tests/fixtures/reject-plugin-db`

## host-globals

Status: **supported**.

Handlers use the standard host forms, type-checked by @types/node: the global fetch(url, { method, headers, body, redirect }) with a Response (status, statusText, ok, url, redirected, bodyUsed, headers.get/has/forEach, text(), json()), Headers and URLSearchParams; process.env.NAME and process.env["NAME"] (string | undefined); the Web Crypto global; and the Node built-in modules (see node-modules). They lower in src/compile/host.rs onto SpacePress\Fetch (HTTPS-only egress policy), SpacePress\Env, SpacePress\Crypto and SpacePress\Node\Module. See config-api.md.

Evidence: `tests/compiler_contracts.rs` (`host_globals_match_node_through_generated_php`)

## node-modules

Status: **supported**.

Handlers can import supported Node built-ins by their node: specifier or bare name, or load them with a static CommonJS require. The runtime checks JavaScript values from these modules. Authored TypeScript assertions to string, number, and boolean check the value before giving it a static type. See the Node built-in entries for supported exports.

Evidence: `tests/compiler_contracts.rs` (`node_modules_typed_use_matches_node`)

## node-buffer

Status: **supported**.

Buffer is a Uint8Array with Node byte encodings, allocation, copying, views, and integer access. allocUnsafe returns zero-filled bytes. Buffer allocations respect PHP’s memory limit. JSON.stringify emits {"type":"Buffer","data":[...]}. Encode bytes as text before returning them from a handler.

Evidence: `tests/compiler_contracts.rs` (`binary_data_matches_node_through_generated_php`)

## node-crypto

Status: **supported**.

Stateful hash and HMAC, one-shot hash, PBKDF2, HKDF, secure random bytes and integers, in-place random filling, UUIDs, and constant-time byte equality. Callback completion runs on SpacePress’s request microtask queue. getHashes reports the implemented algorithms.

Evidence: `tests/compiler_contracts.rs` (`node_crypto_and_web_crypto_match_node_through_generated_php`)

## node-crypto-keys

Status: **supported**.

KeyObject imports and exports RSA, P-256, P-384, and Ed25519 keys. RSA key generation supports up to 4096 bits and uses public exponent 65537. PHP 8.5 is required for RSA-PSS and OAEP digests other than SHA-1. OpenSSL 3.2 or later is required for PKCS#1 v1.5 private decryption. Encrypted PEMs and custom OAEP labels are unavailable.

Evidence: `tests/compiler_contracts.rs` (`node_keys_match_node_through_generated_php`)

## node-crypto-ciphers

Status: **supported**.

AES-128 and AES-256 in CBC and GCM modes. A GCM decipher releases bytes at final() after tag verification. A GCM cipher also returns ciphertext at final().

Evidence: `tests/compiler_contracts.rs` (`node_ciphers_and_zlib_match_node_through_generated_php`)

## web-crypto

Status: **supported**.

The crypto global and node:crypto webcrypto expose SubtleCrypto and getRandomValues. SubtleCrypto supports digest, key import and export, key generation, sign and verify, encrypt and decrypt, and PBKDF2 and HKDF derivation. AES uses 128- or 256-bit keys. The tested Node release reports InvalidAccessException when exporting a non-extractable key.

Evidence: `tests/compiler_contracts.rs` (`node_crypto_and_web_crypto_match_node_through_generated_php`)

## node-crypto-caps

Status: **divergence**.

A createHmac key read from process.env.NAME is trimmed and a blank key produces crypto_key_unavailable. Hash and HMAC inputs are capped at 1 MiB. randomBytes accepts 0 to 1024 bytes. PBKDF2 accepts up to 1,000,000 iterations and limits total work to 1,000,000 HMAC rounds across all output blocks. PBKDF2 salts are capped at 1024 bytes.

Evidence: `tests/compiler_contracts.rs` (`node_crypto_and_web_crypto_match_node_through_generated_php`)

## node-path

Status: **supported**.

POSIX path operations and constants. Relative paths resolve from /. path.posix refers to the POSIX module. Windows paths are unavailable.

Evidence: `tests/compiler_contracts.rs` (`node_utility_modules_match_node_through_generated_php`)

## node-querystring

Status: **supported**.

Parse and stringify Node query strings, including duplicate keys, custom separators and delimiters, and maxKeys.

Evidence: `tests/compiler_contracts.rs` (`node_utility_modules_match_node_through_generated_php`)

## node-string-decoder

Status: **supported**.

StringDecoder retains incomplete byte sequences between writes in UTF-8, UTF-16LE, and base64. SpacePress strings retain a valid UTF-16 surrogate pair across chunks.

Evidence: `tests/compiler_contracts.rs` (`node_utility_modules_match_node_through_generated_php`)

## node-util

Status: **supported**.

Formatting, inspection of supported values, deep equality, callback adapters, deprecation warnings, type predicates, and text encoders. util.inherits supports compiled JavaScript class constructors.

Evidence: `tests/compiler_contracts.rs` (`node_utility_modules_match_node_through_generated_php`)

## node-events

Status: **supported**.

EventEmitter supports listeners, once, promises from events.once, and subclasses in imported JavaScript.

Evidence: `tests/compiler_contracts.rs` (`node_utility_modules_match_node_through_generated_php`)

## node-zlib

Status: **supported**.

Gzip, deflate, raw deflate, and decompression in sync and callback forms. Output is capped at 16 MiB. Streaming and Brotli exports are unavailable.

Evidence: `tests/compiler_contracts.rs` (`node_ciphers_and_zlib_match_node_through_generated_php`)

## typed-event-emitter-subclass

Status: **refused**. Diagnostic: `F2001`.

Define the EventEmitter subclass in an imported JavaScript helper.

Evidence: `tests/fixtures/reject-typed-event-emitter`

## fetch-signal

Status: **refused**. Diagnostic: `F4001`.

Every call already ends after 10 s. credentials, mode, cache and the other browser options are refused because they have no effect server-side.

Evidence: `tests/fixtures/reject-fetch-signal`

## fetch-binary-body

Status: **refused**. Diagnostic: `F4001`.

Send a string (JSON.stringify(value) for JSON) or URLSearchParams. Blob, FormData, ArrayBuffer and stream bodies are not available.

Evidence: `tests/fixtures/reject-fetch-body`

## response-streams

Status: **refused**. Diagnostic: `F4001`.

The body is read in full (at most 1 MiB) before fetch() resolves. Read it with text() or json(); arrayBuffer, blob, formData and clone are refused.

Evidence: `tests/fixtures/reject-response-stream`

## process-env-dynamic

Status: **refused**. Diagnostic: `F4001`.

Name the variable: process.env.NAME or process.env["NAME"]. Computed names, iterating process.env and writes are refused, so request input cannot choose a server variable.

Evidence: `tests/fixtures/reject-process-env-dynamic`

## process-env-host

Status: **refused**. Diagnostic: `F4001`.

WordPress's database login (DB_NAME, DB_USER, DB_PASSWORD, DB_HOST), its keys and salts (AUTH_KEY … NONCE_SALT, SECRET_KEY, SECRET_SALT, WP_CACHE_KEY_SALT) the Secrets API site key (WP_SECRETS_KEY, WP_SECRETS_KEY_PREVIOUS) and core's filesystem and proxy credentials (FTP_USER, FTP_PASS, FTP_PUBKEY, FTP_PRIVKEY, WP_PROXY_USERNAME, WP_PROXY_PASSWORD) can't be read through process.env or env(), and read as unset at runtime on every host. Give the app its own variable.

Evidence: `tests/fixtures/reject-process-env-host`

## process-members

Status: **refused**. Diagnostic: `F4001`.

Handlers run in PHP. Only process.env.NAME and process.platform are supported.

Evidence: `tests/fixtures/reject-process-member`

## process-member-reads

Status: **refused**. Diagnostic: `F4001`.

process.arch, process.version, process.versions, process.release, process.argv, process.title, process.browser and every other process member except env.NAME and platform are refused at the read: Node defines them and SpacePress has no true value for them. Detecting Node itself (process.versions.node, process.release.name) is not decided yet.

Evidence: `tests/fixtures/reject-process-member-read`

## navigator-members

Status: **refused**. Diagnostic: `F4001`.

Authored TypeScript can read navigator.platform and test typeof navigator. Imported JavaScript can also read navigator.userAgent as the fixed SpacePress product token during configuration evaluation and when PHP runs. Other navigator members and indexed reads are refused.

Evidence: `tests/fixtures/reject-navigator-member`

## host-object-values

Status: **refused**. Diagnostic: `F4001`.

navigator and process are not values: passing, assigning, returning, comparing or testing them alone (if (process), process && x) is refused at the name. globalThis.navigator and globalThis.process are refused except under typeof. Writes to either object are refused.

Evidence: `tests/fixtures/reject-host-object-value`

## platform-at-build-time

Status: **refused**. Diagnostic: `F2001`.

process.platform and navigator.platform exist only when PHP runs on the WordPress server, so reading either while a module's top level is evaluated at build time is refused at the read. Read it inside a hook, action, route or job, or a function they call.

Evidence: `tests/fixtures/reject-platform-build-time`

## env-in-handlers

Status: **refused**. Diagnostic: `F4001`.

env("NAME") is a deferred reference inside defineConfig (webhook URLs and secrets, action signatures, upload credentials). Handlers read runtime variables with process.env.NAME.

Evidence: `tests/fixtures/reject-env-handler`

## node-crypto-members

Status: **refused**. Diagnostic: `F2001`.

Use a supported key derivation API, such as pbkdf2 or hkdf, when the protocol permits it.

Evidence: `tests/fixtures/reject-node-crypto-member`

## node-builtins

Status: **refused**. Diagnostic: `F1102`.

Import or statically require a supported Node built-in. Filesystem, process creation, and Node HTTP modules are unavailable to compiled handlers.

Evidence: `tests/fixtures/reject-node-builtin`

## require

Status: **refused**. Diagnostic: `F1102`.

Import or statically require a supported Node built-in. Filesystem, process creation, and Node HTTP modules are unavailable to compiled handlers.

Evidence: `tests/fixtures/reject-require-module`

## spacepress-fetch-import

Status: **refused**. Diagnostic: `F2001`.

fetch and crypto are the standard globals, not "spacepress" exports. Remove them from the import.

Evidence: `tests/fixtures/reject-spacepress-fetch-import`

## build-time-namespaces

Status: **supported**.

A member chain rooted at a module-level object that holds functions (`import * as ns`, `const o = { f }`, `export default { f }`) resolves at compile time: functions compile to helpers and data to the shared captured singleton for that sub-value. Functions may carry own properties set with `f.x = v` or build-time `Object.assign(f, ...)`; they are called and their properties are read the same way. The differential cases `namespaceImport`, `namespaceLocal`, `namespaceDefault`, `functionProperties` and `functionAssign` run in Node and PHP.

Evidence: `tests/compiler_contracts.rs` (`build_time_namespaces_resolve_members_and_refuse_whole_values`)

## namespace-value

Status: **refused**. Diagnostic: `F4001`.

An object that holds functions has no PHP form. Call or read its members directly (`ns.fn(x)`, `ns.value`) instead of passing, storing, spreading, iterating or writing the object.

Evidence: `tests/fixtures/reject-namespace-value`

## function-properties-value

Status: **refused**. Diagnostic: `F4001`.

A PHP closure can't carry properties. Call the function or read its properties directly (`f(x)`, `f.prop`, `f.method(x)`) instead of using it as a value.

Evidence: `tests/fixtures/reject-function-properties-value`

## named-function-expressions

Status: **supported**.

`function name() {}` as an expression binds `name` only inside itself, to itself, as in JavaScript: recursion works, parameters and `var`s of the same name shadow it, and the name is not visible outside. Assigning to the name inside the function throws in strict JavaScript, so it is refused with a pointer; assign to a local variable instead. Local function declarations with a declared signature, and every function in imported JavaScript, may also call themselves; so may a `const`/`let` arrow or function expression (self-referencing-bindings).

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## self-referencing-bindings

Status: **supported**.

A `const` or `let` whose whole initializer is an arrow or function expression (optionally under `as`, `satisfies` or `!`) can be named inside that function, so `const fact = (n) => (n <= 1 ? 1 : n * fact(n - 1))` recurses as in JavaScript. Nothing inside the function can run before the binding holds it, so no runtime check is needed. A parameter or inner binding of the same name shadows it. In typed TypeScript the self-reference is typed by the function's own parameter and return annotations, or by a function-type annotation on the declaration; without them it is refused. A `let` can be reassigned before its closure runs, so its self-reference reads as the declared type (dynamic in imported JavaScript): calling it after it was set to a non-function throws a TypeError, as in JavaScript. Direct reads during initialization and closures created any other way in the initializer stay refused. Mutual recursion between `const` bindings is a forward reference and is refused; use function declarations. See docs/decisions/2026-11-09-self-referencing-bindings.md.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## self-reference-read-during-initialization

Status: **refused**. Diagnostic: `F4001`.

Reading a `const`/`let` in its own initializer throws a ReferenceError in JavaScript. Compute the value without the binding, or make the initializer a function that refers to itself.

Evidence: `tests/fixtures/reject-self-reference-read`

## self-reference-called-during-initialization

Status: **refused**. Diagnostic: `F4001`.

A closure that captures its own binding but is created inside a larger initializer, such as an immediately called function, could run before the binding is assigned, where JavaScript throws a ReferenceError. Only a closure that is the whole initializer may capture its binding; restructure so the function is assigned directly.

Evidence: `tests/fixtures/reject-self-reference-called-in-initializer`

## self-reference-nullable-let

Status: **refused**. Diagnostic: `F4001`.

A `let` can be reassigned before its closure calls it, so the self-call is checked against the declared type, as TypeScript does. Check the binding first (`if (f) f(n - 1)`), declare it as a function type, or use `const`.

Evidence: `tests/fixtures/reject-self-reference-nullable-let`

## self-reference-untyped

Status: **refused**. Diagnostic: `F4001`.

In typed TypeScript a recursive `const` arrow needs its type before its body compiles. Annotate every parameter and the return type, e.g. `const fact = (n: number): number => ...`, or annotate the declaration with a function type.

Evidence: `tests/fixtures/reject-self-reference-untyped`

## this-outside-classes

Status: **supported**.

An ordinary function or object-literal method that reads `this` gets its call receiver: the object for a method call (`obj.m()`, `obj[k]()`), the first argument of `call`/`apply`, and undefined for a plain call (strict mode). Arrows inside see the same `this`. In authored TypeScript, `this` is typed by a `this:` parameter, or for an object-literal method by the literal's own fields. `this` at module level, in a module-level arrow, or before `super()` in a derived constructor is refused with a fix.

Evidence: `tests/compiler_contracts.rs` (`language_constructs_match_node_through_generated_php`)

## tsx-server-components

Status: **supported**.

Functions exported under a capitalized name from `sp/components/*.tsx` compile to PHP functions that return escaped HTML (`\SpacePress\Html`), listed in schema.php `components`; lowercase exports are ordinary helpers. Output matches react-dom/server 19.2.8 byte for byte, apart from its `<!-- -->` text separators and image preload links: null, undefined and booleans render nothing, `{0 && <b/>}` renders 0, numbers print as JavaScript prints them, arrays concatenate, entities are spelled `&amp; &lt; &gt; &quot; &#x27;`, and attributes follow React's names, boolean, style and form-element rules. `&&`, `?:`, `??`, `.map`, `.length` and string and array methods on props work as in handlers. Components are called with one typed props object; `children` is what React passes (one child as itself, several as an array, absent as undefined; type it `ReactNode`), and a component runs only when its element is placed, so children it never places never run. `key` evaluates and is dropped. Async components block until their data is in. Attributes a browser loads or navigates to (`href`, `src`, `action`, `formAction`, `data`, `poster`, `xlink:href` and others, in any letter case) allow http(s), mailto and URLs without a scheme; anything else is a build error when literal and dropped when computed. `on*` attributes never reach the HTML. See docs/decisions/2026-11-08-tsx-to-php.md.

Evidence: `tests/compiler.rs` (`compiled_tsx_renders_the_html_react_renders`)

## jsx-unsafe-url

Status: **refused**. Diagnostic: `F4001`.

Use an http(s) or mailto URL, or one without a scheme (`/path`, `?page=2`, `#top`). A computed URL that fails the same check drops the attribute at render time.

Evidence: `tests/fixtures/reject-jsx-unsafe-url`

## jsx-server-event-handler

Status: **refused**. Diagnostic: `F4001`.

Event handlers run in the browser; move them into a "use client" component.

Evidence: `tests/fixtures/reject-jsx-handler`

## jsx-dangerously-set-inner-html

Status: **refused**. Diagnostic: `F4001`.

Render the value as a child, which is escaped. Trusted markup will use `<Html>`.

Evidence: `tests/fixtures/reject-jsx-inner-html`

## jsx-object-child

Status: **refused**. Diagnostic: `F4001`.

React throws on an object child; render one of its fields, or map a list to elements.

Evidence: `tests/fixtures/reject-jsx-object-child`

## jsx-component-props

Status: **refused**. Diagnostic: `F4001`.

Props are type-checked against the component's annotation like any call; pass values of the declared types.

Evidence: `tests/fixtures/reject-jsx-props`

## jsx-head-elements

Status: **refused**. Diagnostic: `F4001`.

React hoists `<title>`, `<meta>`, `<link>`, `<script>`, `<style>` and `<base>` into the document head, which a server component can't reproduce. Set titles and meta tags with `export const metadata`, import a stylesheet from TSX (`import "./site.css"`), and load a script module with `scripts` in `metadata` (`scripts: ["/app.js"]` is `public/app.js`).

Evidence: `tests/fixtures/reject-jsx-head`

## jsx-in-config

Status: **refused**. Diagnostic: `F1003`.

JSX compiles in `sp/components/`, pages and "use client" files; modules the config imports stay plain TypeScript.

Evidence: `tests/fixtures/reject-jsx-config`

## jsx-in-action-result

Status: **refused**. Diagnostic: `F1003`.

Rendered JSX exists only while a page renders, so the config (and the actions it defines) can't import a component; return data from actions and render it in a component.

Evidence: `tests/fixtures/reject-jsx-action`

## jsx-textarea-children

Status: **refused**. Diagnostic: `F4001`.

Set a textarea's text with `defaultValue` (or `value`), as React asks.

Evidence: `tests/fixtures/reject-jsx-textarea`

## jsx-srcdoc-value

Status: **refused**. Diagnostic: `F4001`.

`srcDoc` is a document parsed as HTML, so it is refused even as a literal. Link to the document with `src`; trusted markup will use `<Html>`.

Evidence: `tests/fixtures/reject-jsx-srcdoc`

## jsx-raw-text-tag-case

Status: **refused**. Diagnostic: `F4001`.

Tag names are matched case-insensitively, as browsers read them: `<sCript>` is `<script>`.

Evidence: `tests/fixtures/reject-jsx-script-case`

## jsx-raw-text-children

Status: **refused**. Diagnostic: `F4001`.

`script`, `style`, `textarea`, `title`, `iframe`, `noscript`, `template`, `xmp`, `noembed`, `noframes`, `plaintext`, `object` and `embed` take only literal children, because their content isn't escaped text.

Evidence: `tests/fixtures/reject-jsx-iframe-child`

## jsx-raw-text-close

Status: **refused**. Diagnostic: `F4001`.

A literal child of a raw-text tag can't contain that tag's closing `</tag`.

Evidence: `tests/fixtures/reject-jsx-raw-close`

## jsx-open-spread

Status: **refused**. Diagnostic: `F4001`.

Spread only objects whose type lists their keys; each key is checked as if written out. `Record<string, …>`, index signatures, `any` and `unknown` are refused.

Evidence: `tests/fixtures/reject-jsx-open-spread`

## jsx-spread-event-handler

Status: **refused**. Diagnostic: `F4001`.

A closed spread's keys meet the same rules as written attributes, so a spread can't add an event handler, `srcDoc` or an unsafe literal URL.

Evidence: `tests/fixtures/reject-jsx-spread-handler`

## jsx-computed-style

Status: **refused**. Diagnostic: `F4001`.

`style` takes an object whose keys are known at build time; values from data are escaped, and values that add declarations or load a `url(` are dropped.

Evidence: `tests/fixtures/reject-jsx-style-keys`

## jsx-attribute-name

Status: **refused**. Diagnostic: `F4001`.

Attribute names match `[a-zA-Z_:][a-zA-Z0-9_.:-]*`.

Evidence: `tests/fixtures/reject-jsx-attribute-name`

## jsx-svg-animation

Status: **refused**. Diagnostic: `F4001`.

SVG `animate`/`set` can rewrite their target's attributes: they never target URL or event attributes, and `values`/`to`/`from`/`by`/`attributeName` must be literal.

Evidence: `tests/fixtures/reject-jsx-svg-animate`

## jsx-use-client

Status: **supported**.

A .tsx file under sp/components/ that starts with "use client" (after comments and other directives such as "use strict") compiles to the WordPress Interactivity API: its server HTML from the server generator, plus a store module the page loads. useState, derived values, handlers, useEffect, useMount, useEvent, useRef (attached to one element of the component with `ref={name}`; `name.current` is that element in handlers and effects), sharedState, useLive (a list read the server seeds and the page keeps current), server action calls, keyed lists (`items.map((item) => <li key={item.id}>…</li>)`) and reactive `&&` and `?:` over elements compile; the browser re-renders lists and conditionals from `<template>`s. Handlers and effects take ordinary browser code: declarations (with destructuring), `if`, `for`, `for…of` (plain or destructured), `for…in`, `while`, `do…while`, labeled `break`/`continue`, `switch`, `try`, `throw` and `return`; nested callbacks, including `async` ones whose `await` stays a real `await`; and browser globals such as `fetch`, `navigator`, `location`, `history`, `localStorage`, timers, `requestAnimationFrame`, the observers, `URL`, `Promise`, `Map`/`Set`, `Intl` and the DOM classes. Page properties can be set (`document.title = t`, `window.location.href = url`, `el.textContent = s` on a local); props, derived values and the globals themselves can't be assigned, and a module-level name that shadows a global is refused. A callback that runs after its handler returns (a timer, a listener, a promise callback) reads derived values, refs and other handlers through the scope the handler captured (`withScope`); a handler can call another, and `await` an async one. Callbacks take parameter defaults, rest parameters and destructuring, and `for await` runs inside an async callback. `this`, `arguments` and `var` are refused in client code.

Evidence: `tests/app_router.rs` (`client_components_compile_to_interactivity_stores`)

## jsx-comments

Status: **supported**.

`<Comments for={item} />` from "spacepress/app" renders the item's thread as the visitor may read it and a form that works without JavaScript. The item's kind must turn `comments` on; who may comment, moderation and reply depth are the kind's and enforced where comments are created, not props.

Evidence: `tests/app_router.rs` (`comments_follow_the_kind_policy_on_every_path`)

## jsx-pagination

Status: **supported**.

`<Pagination page={search.page} pages={n} />` from "spacepress/app" renders numbered links to a listing's other pages as a `<nav>` that works without JavaScript: each link changes only `page` (or `param`) in the current URL, page 1 drops it, and long runs collapse around the current page.

Evidence: `tests/app_router.rs` (`app_router_serves_pages_on_wordpress`)

## jsx-search

Status: **supported**.

`<Search />` and `<SearchResults q={search.q} />` from "spacepress/app" are a search form that works without JavaScript (a GET with `q`) and the matching rows the visitor may read, each its title linked to its kind's URL; one kind pages with `page`, every kind groups per kind. A page that searched is private, noindex and never recorded for purges.

Evidence: `tests/app_router.rs` (`search_pages_answer_as_the_visitor`)

## jsx-live

Status: **supported**.

`<Live id="notes">…</Live>` from "spacepress/app" marks part of a server page the browser keeps current: when something the page read for it changes, the region is rendered again as the visitor and updated in place through the Interactivity router. `id` is a literal, unique on the page; `<Live>` belongs in server components (a client component uses `useLive`).

Evidence: `tests/app_router.rs` (`live_regions_update_in_the_browser`)

## jsx-form-action

Status: **supported**.

`<form action={subscribe}>` in a page or server component posts to the imported action and works without JavaScript: the form is sent form-encoded to the action's endpoint, fields read as the action's input types them, and the visitor comes back to the page with a 303. `useFormState(subscribe)` from "spacepress/app" reads the result or the error once; its `error.fields` and `values` are keyed by the action's input fields. A field inside the form with a literal `name` that isn't one of the action's inputs is a build error, and each named field gets `aria-invalid` and the typed value back after an error by itself. `method` and `encType` on such a form, and an action form inside a "use client" component, are build errors.

Evidence: `tests/app_router.rs` (`forms_work_without_javascript`)

## jsx-use-client-npm

Status: **refused**. Diagnostic: `F1003`.

Client components run in the browser without a bundler: import "react", "spacepress/react", "../_generated/api", and relative modules only.

Evidence: `tests/fixtures/reject-client-npm`

## jsx-use-client-root

Status: **refused**. Diagnostic: `F4001`.

The root element carries the Interactivity directives: wrap fragments, components and conditionals in one element.

Evidence: `tests/fixtures/reject-client-root`

## jsx-children-type

Status: **refused**. Diagnostic: `F4001`.

`children` is what JSX passes: type it `ReactNode`, `JSX.Element`, `string` or `number`. Taking rendered children apart isn't supported.

Evidence: `tests/fixtures/reject-jsx-children-object`

## jsx-config-reachable

Status: **refused**. Diagnostic: `F1003`.

A `.tsx` module the config imports is refused even when its JSX never runs; components live in `sp/components/`.

Evidence: `tests/fixtures/reject-jsx-config-unused`

## jsx-children-type-local

Status: **refused**. Diagnostic: `F4001`.

Every component's `children`, exported or local, is checked where JSX calls it.

Evidence: `tests/fixtures/reject-jsx-children-local`

## jsx-style-spelling

Status: **refused**. Diagnostic: `F4001`.

Browsers read `STYLE` and `Style` as `style`, which SpacePress narrows to the properties its type declares; write `style` in lowercase, as an attribute or a spread key.

Evidence: `tests/fixtures/reject-jsx-style-case`
