import React, { useMemo, useRef, useEffect } from 'react';

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: string;
  disabled?: boolean;
  placeholder?: string;
  rows?: number;
  className?: string;
  onCopy?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onCut?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onDrop?: (e: React.DragEvent<HTMLTextAreaElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
}

const BRACKET_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
};

const CLOSING_BRACKETS = new Set([')', ']', '}']);
const BRACKET_RAINBOW = ['#FFD700', '#DA70D6', '#179FFF'];

const CONTROL_KEYWORDS = new Set([
  'if', 'else', 'elif', 'for', 'while', 'do', 'switch', 'case', 'default',
  'break', 'continue', 'return', 'try', 'except', 'catch', 'throw', 'throws',
  'finally', 'import', 'from', 'as', 'pass', 'raise', 'yield', 'with',
  'using', 'namespace', 'assert', 'del', 'global', 'nonlocal', 'async', 'await',
  'goto',
]);

const TYPE_KEYWORDS = new Set([
  'def', 'class', 'struct', 'enum', 'union', 'typedef', 'template', 'typename',
  'int', 'long', 'short', 'float', 'double', 'char', 'bool', 'boolean', 'byte',
  'void', 'auto', 'const', 'constexpr', 'static', 'extern', 'inline', 'volatile',
  'public', 'private', 'protected', 'virtual', 'override', 'final', 'abstract',
  'interface', 'extends', 'implements', 'package', 'unsigned', 'signed',
  'size_t', 'int64_t', 'uint64_t', 'true', 'false', 'True', 'False', 'None',
  'null', 'NULL', 'nullptr', 'self', 'super', 'this', 'new', 'delete',
  'lambda', 'in', 'is', 'and', 'or', 'not', 'sizeof',
]);

const STD_TYPES_BUILTINS = new Set([
  'std', 'cin', 'cout', 'cerr', 'endl', 'vector', 'string', 'map', 'set',
  'unordered_map', 'unordered_set', 'pair', 'tuple', 'queue', 'priority_queue',
  'stack', 'deque', 'array', 'sort', 'min', 'max', 'abs', 'swap', 'reverse',
  'printf', 'scanf', 'fprintf', 'puts', 'gets', 'fgets', 'malloc', 'calloc',
  'realloc', 'free', 'strlen', 'strcmp', 'strcpy', 'memcpy', 'memset',
  'System', 'String', 'Scanner', 'Math', 'Arrays', 'Collections', 'ArrayList',
  'LinkedList', 'HashMap', 'HashSet', 'TreeMap', 'Integer', 'Long', 'Double',
  'StringBuilder', 'BufferedReader', 'InputStreamReader',
  'print', 'input', 'len', 'range', 'list', 'dict', 'float', 'str', 'sum',
  'enumerate', 'zip', 'any', 'all', 'sorted', 'reversed', 'round', 'pow',
  'open', 'Exception', 'ValueError', 'torch', 'nn', 'np', 'pd', 'sys', 'math',
]);

interface Token {
  text: string;
  color: string;
  italic?: boolean;
}

function tokenizeCode(code: string, language: string): Token[] {
  const isPython = language === 'python' || language === 'colab';
  const tokens: Token[] = [];
  let i = 0;
  let bracketDepth = 0;
  const n = code.length;

  const push = (text: string, color: string, italic = false) => {
    const prev = tokens[tokens.length - 1];
    if (prev && prev.color === color && Boolean(prev.italic) === italic) {
      prev.text += text;
    } else {
      tokens.push({ text, color, italic });
    }
  };

  while (i < n) {
    const ch = code[i];

    // Python triple-quoted strings
    if (isPython && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const q = code.slice(i, i + 3);
      let j = i + 3;
      while (j < n && !code.startsWith(q, j)) {
        if (code[j] === '\\' && j + 1 < n) j += 2;
        else j += 1;
      }
      j = Math.min(n, j + 3);
      push(code.slice(i, j), '#CE9178');
      i = j;
      continue;
    }

    // Comments: # (Python) or // / /* */ (C/C++/Java)
    if (isPython && ch === '#') {
      let j = i + 1;
      while (j < n && code[j] !== '\n') j++;
      push(code.slice(i, j), '#6A9955', true);
      i = j;
      continue;
    }
    if (!isPython && code.startsWith('//', i)) {
      let j = i + 2;
      while (j < n && code[j] !== '\n') j++;
      push(code.slice(i, j), '#6A9955', true);
      i = j;
      continue;
    }
    if (!isPython && code.startsWith('/*', i)) {
      const closeIdx = code.indexOf('*/', i + 2);
      const j = closeIdx === -1 ? n : closeIdx + 2;
      push(code.slice(i, j), '#6A9955', true);
      i = j;
      continue;
    }

    // C/C++ preprocessor directives (#include, #define, etc.)
    if (!isPython && ch === '#') {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(code[j])) j++;
      push(code.slice(i, j), '#C586C0');
      i = j;
      // Optional angle-bracket header on same line
      let ws = i;
      while (ws < n && (code[ws] === ' ' || code[ws] === '\t')) ws++;
      if (ws < n && code[ws] === '<') {
        push(code.slice(i, ws), '#D4D4D4');
        let end = ws + 1;
        while (end < n && code[end] !== '>' && code[end] !== '\n') end++;
        if (end < n && code[end] === '>') end++;
        push(code.slice(ws, end), '#CE9178');
        i = end;
      }
      continue;
    }

    // String / char literals
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && code[j] !== ch && code[j] !== '\n') {
        if (code[j] === '\\' && j + 1 < n) j += 2;
        else j += 1;
      }
      if (j < n && code[j] === ch) j++;
      push(code.slice(i, j), '#CE9178');
      i = j;
      continue;
    }

    // Numbers (hex, float, int)
    if (/[0-9]/.test(ch)) {
      let j = i;
      if (code[j] === '0' && (code[j + 1] === 'x' || code[j + 1] === 'X')) {
        j += 2;
        while (j < n && /[0-9a-fA-F]/.test(code[j])) j++;
      } else {
        while (j < n && /[0-9._eE]/.test(code[j])) j++;
        while (j < n && /[uUlLfF]/.test(code[j])) j++;
      }
      push(code.slice(i, j), '#B5CEA8');
      i = j;
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(code[j])) j++;
      const word = code.slice(i, j);

      // Look ahead for '(' to highlight function calls
      let k = j;
      while (k < n && (code[k] === ' ' || code[k] === '\t')) k++;
      const isCall = k < n && code[k] === '(';

      if (CONTROL_KEYWORDS.has(word)) {
        push(word, '#C586C0');
      } else if (TYPE_KEYWORDS.has(word)) {
        push(word, '#569CD6');
      } else if (STD_TYPES_BUILTINS.has(word)) {
        push(word, isCall ? '#DCDCAA' : '#4EC9B0');
      } else if (isCall) {
        push(word, '#DCDCAA');
      } else {
        push(word, '#9CDCFE');
      }
      i = j;
      continue;
    }

    // Brackets with rainbow depth tinting
    if (ch === '(' || ch === '[' || ch === '{') {
      const color = BRACKET_RAINBOW[bracketDepth % BRACKET_RAINBOW.length];
      bracketDepth++;
      push(ch, color);
      i++;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      const color = BRACKET_RAINBOW[bracketDepth % BRACKET_RAINBOW.length];
      push(ch, color);
      i++;
      continue;
    }

    // Decorators in Python / Java annotations
    if (ch === '@') {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_.]/.test(code[j])) j++;
      push(code.slice(i, j), '#DCDCAA');
      i = j;
      continue;
    }

    // Whitespace / operators / punctuation
    push(ch, '#D4D4D4');
    i++;
  }

  return tokens;
}

const SHARED_FONT_STYLE: React.CSSProperties = {
  fontFamily: "'IBM Plex Mono', 'JetBrains Mono', 'Cascadia Mono', Consolas, monospace",
  fontSize: '13px',
  lineHeight: '21px',
  letterSpacing: '0px',
  wordSpacing: '0px',
  fontVariantLigatures: 'none',
  tabSize: 4,
};

export const CodeEditor: React.FC<CodeEditorProps> = ({
  value,
  onChange,
  language,
  disabled = false,
  placeholder = '// Write your solution here...',
  rows = 15,
  className = '',
  onCopy,
  onCut,
  onPaste,
  onDrop,
  onKeyDown,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const tokens = useMemo(() => tokenizeCode(value || '', language), [value, language]);
  const lineCount = useMemo(() => Math.max(1, (value || '').split('\n').length), [value]);

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  useEffect(() => {
    syncScroll();
  }, [value]);

  const setCursorPos = (ta: HTMLTextAreaElement, start: number, end: number = start) => {
    requestAnimationFrame(() => {
      try {
        ta.selectionStart = start;
        ta.selectionEnd = end;
      } catch {
        // ignore if unmounted
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (onKeyDown) {
      onKeyDown(e);
      if (e.defaultPrevented) return;
    }
    if (disabled) return;

    const ta = e.currentTarget;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const val = ta.value;

    // 1. Tab -> insert 4 spaces (or indent)
    if (e.key === 'Tab') {
      e.preventDefault();
      const updated = val.slice(0, start) + '    ' + val.slice(end);
      onChange(updated);
      setCursorPos(ta, start + 4);
      return;
    }

    // 2. Auto-close brackets & quotes
    if (!e.ctrlKey && !e.metaKey && !e.altKey && BRACKET_PAIRS[e.key]) {
      const open = e.key;
      const close = BRACKET_PAIRS[open];
      const isQuote = open === '"' || open === "'";

      // Wrap highlighted selection cleanly
      if (start !== end) {
        e.preventDefault();
        const selected = val.slice(start, end);
        const updated = val.slice(0, start) + open + selected + close + val.slice(end);
        onChange(updated);
        setCursorPos(ta, start + 1, end + 1);
        return;
      }

      // Overtype closing quote if cursor is already right before same quote
      if (isQuote && val[start] === close && val[start - 1] !== '\\') {
        e.preventDefault();
        setCursorPos(ta, start + 1);
        return;
      }

      // Auto-pair quote only cleanly before whitespace/delimiter/EOL
      if (isQuote) {
        const nextChar = val[start];
        const prevChar = start > 0 ? val[start - 1] : '';
        if (prevChar && /[A-Za-z0-9_]/.test(prevChar)) {
          return; // allow apostrophes inside identifiers/comments naturally
        }
        if (nextChar && !/[\s)\]}\,;:]/.test(nextChar)) {
          return;
        }
      }

      e.preventDefault();
      const updated = val.slice(0, start) + open + close + val.slice(end);
      onChange(updated);
      setCursorPos(ta, start + 1);
      return;
    }

    // 3. Over-type closing bracket if already present right under cursor
    if (!e.ctrlKey && !e.metaKey && !e.altKey && CLOSING_BRACKETS.has(e.key)) {
      if (start === end && val[start] === e.key) {
        e.preventDefault();
        setCursorPos(ta, start + 1);
        return;
      }
    }

    // 4. Backspace deletes empty matching pair together: () [] {} "" ''
    if (e.key === 'Backspace' && start === end && start > 0) {
      const left = val[start - 1];
      const right = val[start];
      if (BRACKET_PAIRS[left] === right) {
        e.preventDefault();
        const updated = val.slice(0, start - 1) + val.slice(start + 1);
        onChange(updated);
        setCursorPos(ta, start - 1);
        return;
      }
    }

    // 5. Enter -> preserve indentation & expand {|} cleanly
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const currentLine = val.slice(lineStart, start);
      const indentMatch = currentLine.match(/^[ \t]*/);
      const baseIndent = indentMatch ? indentMatch[0] : '';
      const trimmedBefore = currentLine.trimEnd();
      const nextChar = val[end] || '';

      if (trimmedBefore.endsWith('{') && nextChar === '}') {
        const insertion = `\n${baseIndent}    \n${baseIndent}`;
        onChange(val.slice(0, start) + insertion + val.slice(end));
        setCursorPos(ta, start + 1 + baseIndent.length + 4);
        return;
      }

      const extraIndent =
        trimmedBefore.endsWith('{') || trimmedBefore.endsWith(':') ? '    ' : '';
      const insertion = `\n${baseIndent}${extraIndent}`;
      onChange(val.slice(0, start) + insertion + val.slice(end));
      setCursorPos(ta, start + insertion.length);
    }
  };

  const minHeightPx = Math.max(180, rows * 21 + 28);

  return (
    <div
      className={`relative flex rounded-xl overflow-hidden border border-slate-700/90 bg-[#1E1E1E] shadow-inner ${className}`}
      style={{ minHeight: `${minHeightPx}px`, height: `${minHeightPx}px` }}
    >
      {/* Line Numbers Gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-11 shrink-0 bg-[#1E1E1E] border-r border-[#2D2D2D] text-[#858585] select-none overflow-hidden text-right pr-2.5 pt-[14px] pb-[14px]"
        style={SHARED_FONT_STYLE}
      >
        {Array.from({ length: lineCount }).map((_, idx) => (
          <div key={idx}>{idx + 1}</div>
        ))}
      </div>

      {/* Synchronized Highlight Backdrop + Transparent Caret Textarea */}
      <div className="relative flex-1 overflow-hidden">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="absolute inset-0 m-0 overflow-hidden whitespace-pre pointer-events-none select-none"
          style={{
            ...SHARED_FONT_STYLE,
            padding: '14px 16px',
            color: '#D4D4D4',
            backgroundColor: '#1E1E1E',
          }}
        >
          {tokens.length > 0 ? (
            <>
              {tokens.map((tok, idx) => (
                <span
                  key={idx}
                  style={{
                    color: tok.color,
                    fontStyle: tok.italic ? 'italic' : 'normal',
                  }}
                >
                  {tok.text}
                </span>
              ))}
              {value.endsWith('\n') ? '\n ' : ''}
            </>
          ) : (
            <span style={{ color: '#6B7280' }}>{placeholder}</span>
          )}
        </pre>

        <textarea
          ref={textareaRef}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          onCopy={onCopy}
          onCut={onCut}
          onPaste={onPaste}
          onDrop={onDrop}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          className="relative z-10 w-full h-full resize-none bg-transparent border-0 outline-none overflow-auto whitespace-pre select-text selection:bg-sky-500/35 disabled:cursor-not-allowed"
          style={{
            ...SHARED_FONT_STYLE,
            padding: '14px 16px',
            color: 'transparent',
            WebkitTextFillColor: 'transparent',
            caretColor: '#FFFFFF',
            userSelect: 'text',
            WebkitUserSelect: 'text',
          }}
        />
      </div>
    </div>
  );
};
