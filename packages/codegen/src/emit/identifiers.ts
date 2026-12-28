const identifierName = /^[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*$/u;

/** Words that cannot name a binding (a type, const or variable) in a TypeScript module. */
const reservedWords = new Set([
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);

/** Whether `text` is a syntactically valid identifier, so it can follow a `.` or stand as an unquoted key. */
export function isIdentifierName(text: string): boolean {
  return identifierName.test(text);
}

/** Whether `text` is a reserved word that cannot name a binding in a module. */
export function isReservedWord(text: string): boolean {
  return reservedWords.has(text);
}

/** `name` as an object key or interface member name: bare when it is an identifier, quoted otherwise. */
export function propertyKey(name: string): string {
  return isIdentifierName(name) ? name : stringLiteral(name);
}

/** `value` as a double-quoted TypeScript string literal. */
export function stringLiteral(value: string): string {
  return JSON.stringify(value);
}
