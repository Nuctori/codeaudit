import type { SyntaxNode } from './pack';

const identifiers = new Set(['identifier', 'property_identifier', 'private_property_identifier', 'field_identifier', 'type_identifier']);

/** web-tree-sitter parses JS strings with UTF-16 offsets, matching SCIP UTF16CodeUnitOffset. */
function range(node: SyntaxNode | null): readonly number[] | undefined {
 if (!node || !identifiers.has(node.type) || node.hasError || node.isMissing) return;
 const a=node.startPosition, b=node.endPosition;
 if (a.row!==b.row || b.column<=a.column || b.column-a.column!==node.text.length) return;
 return [a.row,a.column,b.row,b.column];
}

function terminal(target: SyntaxNode | null): SyntaxNode | null {
 while (target) {
  switch (target.type) {
   case 'parenthesized_expression':
   case 'non_null_expression': {
    const children=target.namedChildren.filter(c=>c.type!=='comment');
    target=children.length===1 ? children[0]! : null;
    break;
   }
   case 'member_expression': target=target.childForFieldName('property'); break;
   case 'attribute': target=target.childForFieldName('attribute'); break;
   case 'selector_expression': target=target.childForFieldName('field'); break;
   case 'conditional_access_expression': {
    const child=target.lastNamedChild;
    target=child?.type==='member_binding_expression' ? child : null;
    break;
   }
   case 'member_access_expression':
   case 'member_binding_expression':
   case 'qualified_name': target=target.childForFieldName('name'); break;
   case 'generic_name': target=target.firstNamedChild; break;
   default: return target;
  }
 }
 return null;
}

export function declarationRange(node: SyntaxNode, name: string): readonly number[] | undefined {
 let id=node.childForFieldName('name');
 if (!id && node.type==='assignment_expression') id=terminal(node.childForFieldName('left'));
 if (!id && node.type==='lambda') {
  let parent=node.parent;
  while (parent?.type==='parenthesized_expression') parent=parent.parent;
  id=parent?.childForFieldName('left') ?? null;
 }
 return id?.text===name ? range(id) : undefined;
}

/** Only unwrap a syntactic callee. Never descend into arguments, computed keys, or a nested call. */
export function invocationRange(node: SyntaxNode): readonly number[] | undefined {
 const fn=node.childForFieldName('function') ?? node.childForFieldName('constructor') ?? node.childForFieldName('type');
 return range(terminal(fn));
}
