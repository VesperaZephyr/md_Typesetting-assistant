import { snippetCompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';

const basic = ('alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega ' +
  'sum prod int iint iiint oint lim limsup liminf sup inf max min sin cos tan log ln exp det dim ker gcd partial nabla infty forall exists neg land lor implies iff ' +
  'in notin subset subseteq supset supseteq cup cap bigcup bigcap emptyset varnothing setminus times otimes oplus circ cdot cdots ldots equiv cong simeq approx neq leq geq pm mapsto to rightarrow leftarrow Rightarrow Leftrightarrow longrightarrow hookrightarrow ' +
  'left right langle rangle quad qquad displaystyle begin end').split(' ');
const args = ('sqrt mathbb mathcal mathrm mathbf mathsf mathfrak boldsymbol operatorname text overline underline hat bar vec tilde label ref eqref autoref cref Cref section subsection emph textbf').split(' ');
const commands: Completion[] = [
  ...basic.map(label => ({ label, type: 'keyword' })),
  ...args.map(label => snippetCompletion(label + '{#{1}}#{0}', { label, type: 'function', detail: '{…}' })),
  ...['frac','dfrac','tfrac','binom','overset','underset'].map(label =>
    snippetCompletion(label + '{#{1}}{#{2}}#{0}', { label, type: 'function', detail: '{…}{…}' })),
];
const environments = 'equation equation* align align* aligned gather gather* multline multline* cases matrix pmatrix bmatrix array tikzcd theorem lemma definition proof example proposition corollary enumerate itemize'.split(' ');

export function mathCompletion(getMacros: () => string) {
  return (context: CompletionContext) => {
    const { state, pos } = context;
    const ref = context.matchBefore(/\\(?:eqref|ref|autoref|[cC]ref)\*?\{[^{}\n]*$/);
    const env = context.matchBefore(/\\(?:begin|end)\{[a-zA-Z*]*$/);
    const cmd = context.matchBefore(/\\[A-Za-z@]*$/);
    if (!ref && !env && !cmd) return null;
    const line = state.doc.lineAt(pos);
    if (/CodeText|InlineCode|Comment|FencedCode/.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
    if (env) {
      const from = env.from + env.text.indexOf('{') + 1;
      const closed = state.sliceDoc(pos, pos+1) === '}';
      return { from, options: environments.map(label => {
        if (closed || env.text.startsWith('\\end')) return { label, apply: label + (closed ? '' : '}') };
        return snippetCompletion(label + '}\n\t#{1}\n\\end{' + label + '}#{0}', { label, detail: '插入环境' });
      }) };
    }
    if (ref) {
      const from = ref.from + Math.max(ref.text.lastIndexOf('{'), ref.text.lastIndexOf(',')) + 1;
      const suffix = /[,}]/.test(state.sliceDoc(pos, pos+1)) ? '' : '}';
      const options: Completion[] = [];
      const source = state.doc.toString();
      for (const match of source.matchAll(/\\label\s*\{([^{}\n]+)\}/g)) {
        const at = state.doc.lineAt(match.index!);
        if (/(?<!\\)%/.test(at.text.slice(0, match.index! - at.from))) continue;
        const hint = at.text.replace(match[0], '').trim() || (at.number > 1 ? state.doc.line(at.number-1).text.trim() : '');
        options.push({ label: match[1], apply: match[1] + suffix, detail: '行 ' + at.number + ' · ' + hint.slice(0, 32), type: 'reference' });
      }
      return { from, options };
    }
    if (!cmd || (cmd.from > line.from && state.sliceDoc(cmd.from-1, cmd.from) === '\\')) return null;
    const personal = new Map<string, Completion>();
    for (const m of (getMacros() + '\n' + state.doc.toString()).matchAll(/\\(?:newcommand|renewcommand|DeclareMathOperator|def)\*?\s*\{?\\([a-zA-Z@]+)\}?(?:\[(\d)\])?/g)) {
      const label = m[1];
      const fields = Array.from({ length: Number(m[2] || 0) }, (_, i) => '{#{' + (i+1) + '}}').join('');
      personal.set(label, snippetCompletion(label + fields + '#{0}', { label, detail: '自定义宏', boost: 10 }));
    }
    return { from: cmd.from + 1, options: [...personal.values(), ...commands.filter(c => !personal.has(c.label))],
      validFor: /^[a-zA-Z@]*$/ };
  };
}
