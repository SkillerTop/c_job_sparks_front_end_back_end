import ts from 'typescript';

export const unwrapExpression = (node) => {
  while (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))
    node = node.expression;
  return node;
};

export const collectLocalizedStrings = (expression, record, labelsOnly = false) => {
  const node = unwrapExpression(expression);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    record(node.text, node);
  } else if (ts.isObjectLiteralExpression(node)) {
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : '';
      if (!labelsOnly || name === 'label') collectLocalizedStrings(property.initializer, record, labelsOnly);
    }
  } else if (ts.isArrayLiteralExpression(node)) {
    for (const item of node.elements) collectLocalizedStrings(item, record, labelsOnly);
  }
};
