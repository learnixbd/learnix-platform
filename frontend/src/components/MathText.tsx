import React, { useMemo } from 'react';
import katex from 'katex';

interface MathTextProps {
  text?: string | null;
  className?: string;
}

type Segment =
  | { type: 'text'; value: string }
  | { type: 'inline'; value: string }
  | { type: 'block'; value: string };

const DELIMITER_REGEX =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$\\])+\$)/g;

const BARE_LATEX_COMMAND_REGEX =
  /\\(?:frac|sqrt|sum|int|lim|sin|cos|tan|log|ln|alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|omega|Delta|Sigma|Omega|times|div|pm|mp|leq|geq|le|ge|neq|ne|approx|equiv|infty|rightarrow|leftarrow|Rightarrow|Leftarrow|vec|bar|hat|overline|underline|cdot|circ|degree|angle|triangle|perp|parallel|subset|subseteq|cup|cap|in|notin|forall|exists|partial|nabla|binom|text|mathrm|mathbf)\b/;

function tokenizeMath(input: string): Segment[] {
  if (!input) return [];
  const segments: Segment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  DELIMITER_REGEX.lastIndex = 0;

  while ((match = DELIMITER_REGEX.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: input.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('$$') && raw.endsWith('$$')) {
      segments.push({ type: 'block', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('\\[') && raw.endsWith('\\]')) {
      segments.push({ type: 'block', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('\\(') && raw.endsWith('\\)')) {
      segments.push({ type: 'inline', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('$') && raw.endsWith('$')) {
      segments.push({ type: 'inline', value: raw.slice(1, -1).trim() });
    } else {
      segments.push({ type: 'text', value: raw });
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < input.length) {
    const tail = input.slice(lastIndex);
    // If the entire string had no delimiters but contains bare LaTeX commands and no Bengali characters, render as inline math
    if (segments.length === 0 && BARE_LATEX_COMMAND_REGEX.test(tail) && !/[\u0980-\u09FF]/.test(tail)) {
      segments.push({ type: 'inline', value: tail.trim() });
    } else {
      segments.push({ type: 'text', value: tail });
    }
  }

  return segments;
}

function renderKatexHtml(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'html',
    });
  } catch {
    return expr;
  }
}

export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  const segments = useMemo(() => tokenizeMath(text ?? ''), [text]);

  if (!text) return null;

  return (
    <span className={`learnix-math-text whitespace-pre-wrap break-words ${className}`}>
      {segments.map((seg, i) => {
        if (seg.type === 'text') {
          return <React.Fragment key={i}>{seg.value}</React.Fragment>;
        }
        const html = renderKatexHtml(seg.value, seg.type === 'block');
        if (seg.type === 'block') {
          return (
            <span
              key={i}
              className="block my-2 overflow-x-auto py-0.5"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return (
          <span
            key={i}
            className="inline-block align-baseline"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
};
