//! `"spacepress/styles"`: the declarations in types/spacepress/styles.d.ts name exactly the starters the
//! compiler exports (src/style.rs `starters`), and each starter is a valid style.

#[test]
fn styles_d_ts_declares_every_starter() {
    let declarations =
        std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/types/spacepress/styles.d.ts")).unwrap();
    let mut declared: Vec<&str> = declarations
        .lines()
        .filter_map(|line| line.strip_prefix("export declare const "))
        .filter_map(|rest| rest.split(':').next())
        .collect();
    let mut exported: Vec<&str> = spacepress::style::starters().iter().map(|(name, _)| *name).collect();
    declared.sort_unstable();
    exported.sort_unstable();
    assert_eq!(declared, exported);
    for (name, starter) in spacepress::style::starters() {
        spacepress::style::Config::from_json(&starter).unwrap_or_else(|e| panic!("{name}: {e}"));
    }
}
