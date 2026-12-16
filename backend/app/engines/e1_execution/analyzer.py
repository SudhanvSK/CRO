"""
Static Time & Space Complexity Analyzer for Python, C, C++, and Java submissions.
Used in Faculty and Student Evaluation PDF Reports (zero external dependencies).
"""

import ast
import re
from typing import Any, Dict, List, Set, Tuple


_LOG_STEP_RE = re.compile(r"(\*=|/=|>>=|<<=|\*\s*2|/\s*2|>>\s*1|<<\s*1)")
_SORT_CALL_RE = re.compile(r"\b(?:std::sort|std::stable_sort|Arrays\.sort|Collections\.sort|qsort|\.sort)\s*\(")
_MATRIX_ALLOC_RE = re.compile(
    r"(?:vector\s*<\s*vector\s*<|\[\s*\]\s*\[\s*\]|new\s+[A-Za-z_][A-Za-z0-9_]*\s*\[[^\]]+\]\s*\[[^\]]+\])"
)
_ARRAY_ALLOC_RE = re.compile(
    r"(?:\bvector\s*<|\bmap\s*<|\bunordered_map\s*<|\bset\s*<|\bunordered_set\s*<|\bArrayList\b|\bHashMap\b|\bHashSet\b|\bmalloc\s*\(|\bcalloc\s*\(|\bnew\s+[A-Za-z_][A-Za-z0-9_]*\s*\[)"
)


def _complexity_from_signals(
    loop_depth: int,
    has_sort: bool,
    has_log_loop: bool,
    recursive_calls_max: int,
    array_alloc: bool,
    matrix_alloc: bool,
    uses_recursion: bool,
) -> Tuple[str, str]:
    """Derive canonical Big-O Time and Space complexity labels."""
    if recursive_calls_max >= 2 and loop_depth == 0:
        time_c = "O(2^n)"
    elif loop_depth == 0:
        if has_sort:
            time_c = "O(n log n)"
        elif uses_recursion:
            time_c = "O(n)"
        elif has_log_loop:
            time_c = "O(log n)"
        else:
            time_c = "O(1)"
    elif loop_depth == 1:
        if has_sort:
            time_c = "O(n log n)"
        elif has_log_loop:
            time_c = "O(log n)"
        elif uses_recursion:
            time_c = "O(n^2)"
        else:
            time_c = "O(n)"
    elif loop_depth == 2:
        if has_log_loop:
            time_c = "O(n log n)"
        else:
            time_c = "O(n^2)"
    else:
        time_c = f"O(n^{min(loop_depth, 4)})"

    if matrix_alloc:
        space_c = "O(n^2)"
    elif array_alloc or uses_recursion:
        space_c = "O(n)"
    else:
        space_c = "O(1)"

    return time_c, space_c


class _PythonAstVisitor(ast.NodeVisitor):
    """AST walker capturing loop depth, recursion, sorting, log steps, and container allocations."""

    def __init__(self) -> None:
        self.current_loop_depth = 0
        self.max_loop_depth = 0
        self.function_stack: List[str] = []
        self.recursive_calls_per_fn: Dict[str, int] = {}
        self.has_sort = False
        self.has_log_loop = False
        self.has_array_alloc = False
        self.has_matrix_alloc = False

    def visit_FunctionDef(self, node: ast.FunctionDef) -> Any:
        self.function_stack.append(node.name)
        self.recursive_calls_per_fn.setdefault(node.name, 0)
        self.generic_visit(node)
        self.function_stack.pop()

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> Any:
        self.function_stack.append(node.name)
        self.recursive_calls_per_fn.setdefault(node.name, 0)
        self.generic_visit(node)
        self.function_stack.pop()

    def _visit_loop(self, node: ast.AST) -> None:
        self.current_loop_depth += 1
        if self.current_loop_depth > self.max_loop_depth:
            self.max_loop_depth = self.current_loop_depth
        self.generic_visit(node)
        self.current_loop_depth -= 1

    def visit_For(self, node: ast.For) -> Any:
        self._visit_loop(node)

    def visit_AsyncFor(self, node: ast.AsyncFor) -> Any:
        self._visit_loop(node)

    def visit_While(self, node: ast.While) -> Any:
        body_src = ast.unparse(node) if hasattr(ast, "unparse") else ""
        if body_src and _LOG_STEP_RE.search(body_src):
            self.has_log_loop = True
        self._visit_loop(node)

    def visit_ListComp(self, node: ast.ListComp) -> Any:
        depth = len(node.generators)
        if depth >= 2:
            self.has_matrix_alloc = True
        else:
            self.has_array_alloc = True
        self.current_loop_depth += depth
        if self.current_loop_depth > self.max_loop_depth:
            self.max_loop_depth = self.current_loop_depth
        self.generic_visit(node)
        self.current_loop_depth -= depth

    def visit_DictComp(self, node: ast.DictComp) -> Any:
        self.has_array_alloc = True
        depth = len(node.generators)
        self.current_loop_depth += depth
        if self.current_loop_depth > self.max_loop_depth:
            self.max_loop_depth = self.current_loop_depth
        self.generic_visit(node)
        self.current_loop_depth -= depth

    def visit_SetComp(self, node: ast.SetComp) -> Any:
        self.has_array_alloc = True
        depth = len(node.generators)
        self.current_loop_depth += depth
        if self.current_loop_depth > self.max_loop_depth:
            self.max_loop_depth = self.current_loop_depth
        self.generic_visit(node)
        self.current_loop_depth -= depth

    def visit_Call(self, node: ast.Call) -> Any:
        if isinstance(node.func, ast.Name):
            fname = node.func.id
            if fname in self.function_stack:
                self.recursive_calls_per_fn[fname] = self.recursive_calls_per_fn.get(fname, 0) + 1
            if fname == "sorted":
                self.has_sort = True
            elif fname in ("list", "dict", "set"):
                self.has_array_alloc = True
        elif isinstance(node.func, ast.Attribute):
            if node.func.attr == "sort":
                self.has_sort = True
            elif node.func.attr == "append":
                self.has_array_alloc = True
                if self.current_loop_depth >= 1 and isinstance(node.args[0], ast.List) if node.args else False:
                    self.has_matrix_alloc = True
        self.generic_visit(node)

    def visit_List(self, node: ast.List) -> Any:
        if len(node.elts) > 1 or any(isinstance(e, ast.List) for e in node.elts):
            if any(isinstance(e, ast.List) for e in node.elts):
                self.has_matrix_alloc = True
            else:
                self.has_array_alloc = True
        self.generic_visit(node)

    def visit_Mult(self, node: ast.Mult) -> Any:
        # Handle `[0] * n` or `[[0] * m for ...]` patterns checked via BinOp
        self.generic_visit(node)

    def visit_BinOp(self, node: ast.BinOp) -> Any:
        if isinstance(node.op, ast.Mult):
            if isinstance(node.left, ast.List) or isinstance(node.right, ast.List):
                self.has_array_alloc = True
        elif isinstance(node.op, (ast.FloorDiv, ast.Div, ast.RShift, ast.LShift)) and self.current_loop_depth >= 1:
            if isinstance(node.right, ast.Constant) and node.right.value in (2, 1):
                self.has_log_loop = True
        self.generic_visit(node)


def _strip_c_style_comments_and_strings(code: str) -> str:
    """Strip C/C++/Java comments and string literals safely for static control-flow inspection."""
    out: List[str] = []
    i = 0
    n = len(code)
    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""
        if ch == "/" and nxt == "/":
            i += 2
            while i < n and code[i] != "\n":
                i += 1
        elif ch == "/" and nxt == "*":
            i += 2
            while i + 1 < n and not (code[i] == "*" and code[i + 1] == "/"):
                i += 1
            i += 2
        elif ch in ('"', "'"):
            quote = ch
            out.append(" ")
            i += 1
            while i < n:
                if code[i] == "\\":
                    i += 2
                    continue
                if code[i] == quote:
                    i += 1
                    break
                i += 1
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def _analyze_python(source_code: str, lines_of_code: int) -> Dict[str, Any]:
    tree = ast.parse(source_code)
    visitor = _PythonAstVisitor()
    visitor.visit(tree)

    recursive_max = max(visitor.recursive_calls_per_fn.values(), default=0)
    uses_recursion = recursive_max > 0
    time_c, space_c = _complexity_from_signals(
        loop_depth=visitor.max_loop_depth,
        has_sort=visitor.has_sort,
        has_log_loop=visitor.has_log_loop,
        recursive_calls_max=recursive_max,
        array_alloc=visitor.has_array_alloc,
        matrix_alloc=visitor.has_matrix_alloc,
        uses_recursion=uses_recursion,
    )

    observations = _build_observations(
        time_c,
        space_c,
        visitor.max_loop_depth,
        uses_recursion,
        visitor.has_sort,
        visitor.has_log_loop,
        "Python AST",
    )
    return {
        "time_complexity": time_c,
        "space_complexity": space_c,
        "loop_depth": visitor.max_loop_depth,
        "uses_recursion": uses_recursion,
        "lines_of_code": lines_of_code,
        "observations": observations,
    }


def _analyze_c_like(source_code: str, language: str, lines_of_code: int) -> Dict[str, Any]:
    cleaned = _strip_c_style_comments_and_strings(source_code)
    tokens = re.findall(r"\b(?:for|while|do)\b|\{|\}|;", cleaned)

    brace_depth = 0
    loop_brace_depths: List[int] = []
    pending_loop_header = False
    max_loop_depth = 0

    for idx, tok in enumerate(tokens):
        if tok in ("for", "while", "do"):
            pending_loop_header = True
            current = len(loop_brace_depths) + 1
            if current > max_loop_depth:
                max_loop_depth = current
        elif tok == "{":
            brace_depth += 1
            if pending_loop_header:
                loop_brace_depths.append(brace_depth)
                pending_loop_header = False
        elif tok == "}":
            while loop_brace_depths and loop_brace_depths[-1] == brace_depth:
                loop_brace_depths.pop()
            if brace_depth > 0:
                brace_depth -= 1
        elif tok == ";":
            # Keep single-line for(i=0;i<n;i++) conditions inside header; reset only if non-header statement
            if pending_loop_header and idx > 0 and tokens[idx - 1] == "}":
                pending_loop_header = False

    # Detect recursion in non-main functions
    fn_names: Set[str] = set()
    for match in re.finditer(
        r"\b(?:int|long|void|bool|double|float|char|string|auto|public|private|protected|static|\w+)\s+([A-Za-z_]\w*)\s*\([^;{}]*\)\s*\{",
        cleaned,
    ):
        name = match.group(1)
        if name not in ("if", "for", "while", "switch", "catch", "main"):
            fn_names.add(name)

    recursive_max = 0
    for name in fn_names:
        calls = len(re.findall(rf"\b{re.escape(name)}\s*\(", cleaned))
        # Minus 1 for the declaration/definition itself
        self_calls = max(0, calls - 1)
        if self_calls > recursive_max:
            recursive_max = self_calls

    uses_recursion = recursive_max > 0
    has_sort = bool(_SORT_CALL_RE.search(cleaned))
    has_log_loop = bool(_LOG_STEP_RE.search(cleaned))
    matrix_alloc = bool(_MATRIX_ALLOC_RE.search(cleaned))
    array_alloc = matrix_alloc or bool(_ARRAY_ALLOC_RE.search(cleaned)) or bool(
        re.search(r"\b(?:int|long|double|float|char|bool)\s+\w+\s*\[[^\]]+\]", cleaned)
    )

    time_c, space_c = _complexity_from_signals(
        loop_depth=max_loop_depth,
        has_sort=has_sort,
        has_log_loop=has_log_loop,
        recursive_calls_max=recursive_max,
        array_alloc=array_alloc,
        matrix_alloc=matrix_alloc,
        uses_recursion=uses_recursion,
    )

    observations = _build_observations(
        time_c,
        space_c,
        max_loop_depth,
        uses_recursion,
        has_sort,
        has_log_loop,
        f"{language.upper()} Static Parser",
    )
    return {
        "time_complexity": time_c,
        "space_complexity": space_c,
        "loop_depth": max_loop_depth,
        "uses_recursion": uses_recursion,
        "lines_of_code": lines_of_code,
        "observations": observations,
    }


def _build_observations(
    time_c: str,
    space_c: str,
    loop_depth: int,
    uses_recursion: bool,
    has_sort: bool,
    has_log_loop: bool,
    engine_label: str,
) -> List[str]:
    notes: List[str] = []
    if time_c == "O(1)":
        notes.append("Constant-time solution with no iterative loops or recursion.")
    elif time_c == "O(log n)":
        notes.append("Logarithmic scaling loop detected via step division/bitshift.")
    elif time_c == "O(n)":
        notes.append("Single linear pass over input elements; efficient for large inputs.")
    elif time_c == "O(n log n)":
        notes.append("Linearithmic pattern driven by sorting or logarithmic inner reduction.")
    elif time_c == "O(n^2)":
        notes.append(f"Quadratic time complexity detected (loop depth {loop_depth}); review for large N > 10^4.")
    elif time_c == "O(2^n)":
        notes.append("Branching recursion detected; consider memoization or dynamic programming.")
    else:
        notes.append(f"Deep nested iteration (depth {loop_depth}) increases runtime steeply with input size.")

    if uses_recursion:
        notes.append("Recursion adds stack frame overhead proportional to recursion depth.")
    if has_sort:
        notes.append("Uses built-in sort routine (typically O(n log n) comparison sort).")
    if has_log_loop and loop_depth >= 1:
        notes.append("Contains halving/doubling loop progression inside iteration.")
    if space_c == "O(1)":
        notes.append("Uses constant auxiliary memory without dynamic container allocations.")
    elif space_c == "O(n)":
        notes.append("Uses linear auxiliary storage (array/list/map or recursion stack).")
    else:
        notes.append("Allocates 2D/matrix auxiliary storage (quadratic memory footprint).")

    notes.append(f"Estimated statically via {engine_label}.")
    return notes


def analyze_code_complexity(source_code: str, language: str) -> Dict[str, Any]:
    """
    Analyze submitted source code to estimate Time Complexity, Space Complexity,
    nesting depth, recursion usage, and concise engineering observations.
    """
    code = (source_code or "").strip()
    if not code:
        return {
            "time_complexity": "N/A",
            "space_complexity": "N/A",
            "loop_depth": 0,
            "uses_recursion": False,
            "lines_of_code": 0,
            "observations": ["No source code submitted yet for this problem."],
        }

    non_empty_lines = [
        ln for ln in code.splitlines()
        if ln.strip() and not ln.strip().startswith("#") and not ln.strip().startswith("//")
    ]
    loc = max(1, len(non_empty_lines))
    lang = (language or "python").strip().lower()

    if lang in ("python", "py"):
        try:
            return _analyze_python(code, loc)
        except SyntaxError:
            # Fallback conservatively without failing report generation
            return _analyze_c_like(code, "python-fallback", loc)

    return _analyze_c_like(code, lang, loc)
