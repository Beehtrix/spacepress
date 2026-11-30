import { formatMinorUnits, parseCsv, parseMinorUnits, type MoneyFormat } from "spacepress/server";

const notation: MoneyFormat = { scale: 2, decimalSeparator: ".", groupSeparator: "," };
const rows: string[][] = parseCsv("coffee,12.34", ",");
const minor: number = parseMinorUnits(rows[0][1], notation);
const display: string = formatMinorUnits(minor, notation);

// @ts-expect-error The delimiter is explicit.
parseCsv("a,b");
// @ts-expect-error Decimal input originates as text.
parseMinorUnits(12.34, notation);
// @ts-expect-error Grouping must be specified, including when it is disabled.
parseMinorUnits("1.00", { scale: 2, decimalSeparator: "." });
// @ts-expect-error Minor units are a number.
formatMinorUnits(display, notation);
