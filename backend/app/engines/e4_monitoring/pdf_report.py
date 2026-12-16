"""
Zero-Dependency Pure-Python PDF 1.4 Report Generator.
Builds cleanly paginated, styled A4 PDF reports for Faculty Batch Evaluations
and Individual Student Performance + Complexity Analysis.
"""

from typing import Any, Dict, List, Optional, Tuple


_UNICODE_REPLACEMENTS = {
    "\u2014": "--",
    "\u2013": "-",
    "\u2022": "*",
    "\u00b7": "*",
    "\u2264": "<=",
    "\u2265": ">=",
    "\u00d7": "x",
    "\u2192": "->",
    "\u2018": "'",
    "\u2019": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u2026": "...",
    "\u00b5": "u",
    "\u03bc": "u",
}


def _safe_ascii(text: Any) -> str:
    s = str(text if text is not None else "")
    for src, dst in _UNICODE_REPLACEMENTS.items():
        s = s.replace(src, dst)
    return s.encode("latin-1", errors="replace").decode("latin-1")


def _pdf_escape(text: Any) -> str:
    s = _safe_ascii(text)
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _wrap_text(text: str, max_chars: int) -> List[str]:
    clean = " ".join(_safe_ascii(text).split())
    if not clean:
        return [""]
    words = clean.split(" ")
    lines: List[str] = []
    cur = ""
    for w in words:
        if len(w) > max_chars:
            if cur:
                lines.append(cur)
                cur = ""
            for i in range(0, len(w), max_chars):
                lines.append(w[i : i + max_chars])
            continue
        candidate = f"{cur} {w}".strip() if cur else w
        if len(candidate) <= max_chars:
            cur = candidate
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def _truncate(text: Any, max_len: int) -> str:
    s = _safe_ascii(text).strip()
    if len(s) <= max_len:
        return s
    if max_len <= 3:
        return s[:max_len]
    return s[: max_len - 3] + "..."


class _PdfCanvas:
    """Minimalist A4 multi-page PDF 1.4 canvas using standard Helvetica & Courier Type 1 fonts."""

    PAGE_W = 595.28
    PAGE_H = 841.89
    MARGIN_X = 40.0
    MARGIN_BOTTOM = 48.0

    def __init__(self, doc_title: str) -> None:
        self.doc_title = _safe_ascii(doc_title)
        self.pages: List[List[str]] = [[]]
        self.y = self.PAGE_H - 44.0

    @property
    def _ops(self) -> List[str]:
        return self.pages[-1]

    @property
    def content_width(self) -> float:
        return self.PAGE_W - (2 * self.MARGIN_X)

    def ensure_space(self, needed_height: float) -> None:
        if self.y - needed_height < self.MARGIN_BOTTOM:
            self.new_page()

    def new_page(self) -> None:
        self.pages.append([])
        self.y = self.PAGE_H - 44.0

    def draw_rect(
        self,
        x: float,
        y_top: float,
        w: float,
        h: float,
        fill_rgb: Optional[Tuple[float, float, float]] = None,
        stroke_rgb: Optional[Tuple[float, float, float]] = None,
        line_width: float = 0.6,
    ) -> None:
        y_bottom = y_top - h
        parts: List[str] = ["q"]
        if fill_rgb:
            parts.append(f"{fill_rgb[0]:.3f} {fill_rgb[1]:.3f} {fill_rgb[2]:.3f} rg")
        if stroke_rgb:
            parts.append(f"{stroke_rgb[0]:.3f} {stroke_rgb[1]:.3f} {stroke_rgb[2]:.3f} RG {line_width:.2f} w")
        parts.append(f"{x:.2f} {y_bottom:.2f} {w:.2f} {h:.2f} re")
        if fill_rgb and stroke_rgb:
            parts.append("B")
        elif fill_rgb:
            parts.append("f")
        else:
            parts.append("S")
        parts.append("Q")
        self._ops.append(" ".join(parts))

    def draw_line(
        self,
        x1: float,
        y1: float,
        x2: float,
        y2: float,
        rgb: Tuple[float, float, float] = (0.82, 0.85, 0.90),
        width: float = 0.6,
    ) -> None:
        self._ops.append(
            f"q {rgb[0]:.3f} {rgb[1]:.3f} {rgb[2]:.3f} RG {width:.2f} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S Q"
        )

    def draw_text(
        self,
        x: float,
        y: float,
        text: Any,
        size: float = 9.5,
        font: str = "F1",
        rgb: Tuple[float, float, float] = (0.10, 0.13, 0.20),
    ) -> None:
        esc = _pdf_escape(text)
        self._ops.append(
            f"BT /{font} {size:.1f} Tf {rgb[0]:.3f} {rgb[1]:.3f} {rgb[2]:.3f} rg 1 0 0 1 {x:.2f} {y:.2f} Tm ({esc}) Tj ET"
        )

    def draw_banner(self, title: str, subtitle: str, badge: str) -> None:
        h = 64.0
        self.ensure_space(h + 10)
        self.draw_rect(
            self.MARGIN_X,
            self.y,
            self.content_width,
            h,
            fill_rgb=(0.06, 0.13, 0.26),
            stroke_rgb=(0.15, 0.35, 0.65),
        )
        self.draw_text(self.MARGIN_X + 16, self.y - 24, title, size=15.0, font="F2", rgb=(1.0, 1.0, 1.0))
        self.draw_text(self.MARGIN_X + 16, self.y - 44, subtitle, size=9.0, font="F1", rgb=(0.76, 0.85, 0.96))
        if badge:
            self.draw_text(
                self.MARGIN_X + self.content_width - 145,
                self.y - 23,
                _truncate(badge, 24),
                size=8.5,
                font="F2",
                rgb=(0.35, 0.85, 0.95),
            )
        self.y -= (h + 14.0)

    def draw_section_heading(self, title: str) -> None:
        self.ensure_space(32.0)
        self.draw_text(self.MARGIN_X, self.y - 12, title, size=11.0, font="F2", rgb=(0.08, 0.22, 0.45))
        self.draw_line(self.MARGIN_X, self.y - 17, self.MARGIN_X + self.content_width, self.y - 17, (0.20, 0.48, 0.85), 1.0)
        self.y -= 24.0

    def draw_kpi_row(self, cards: List[Tuple[str, str, str]]) -> None:
        if not cards:
            return
        gap = 8.0
        n = len(cards)
        card_w = (self.content_width - gap * (n - 1)) / n
        card_h = 50.0
        self.ensure_space(card_h + 10)
        for idx, (label, val, sub) in enumerate(cards):
            cx = self.MARGIN_X + idx * (card_w + gap)
            self.draw_rect(cx, self.y, card_w, card_h, fill_rgb=(0.96, 0.97, 0.99), stroke_rgb=(0.82, 0.86, 0.92))
            self.draw_text(cx + 8, self.y - 14, _truncate(label, 22), size=7.5, font="F2", rgb=(0.38, 0.44, 0.54))
            self.draw_text(cx + 8, self.y - 31, _truncate(val, 18), size=12.5, font="F2", rgb=(0.07, 0.14, 0.28))
            if sub:
                self.draw_text(cx + 8, self.y - 43, _truncate(sub, 24), size=7.0, font="F1", rgb=(0.45, 0.50, 0.58))
        self.y -= (card_h + 14.0)

    def draw_table(
        self,
        headers: List[str],
        rows: List[List[str]],
        col_widths: List[float],
        font_size: float = 8.0,
    ) -> None:
        header_h = 20.0
        row_h = 18.0
        self.ensure_space(header_h + row_h + 6)

        def _render_header() -> None:
            self.draw_rect(
                self.MARGIN_X,
                self.y,
                sum(col_widths),
                header_h,
                fill_rgb=(0.12, 0.22, 0.38),
                stroke_rgb=(0.12, 0.22, 0.38),
            )
            cx = self.MARGIN_X
            for title, w in zip(headers, col_widths):
                max_ch = max(4, int((w - 8) / (font_size * 0.56)))
                self.draw_text(cx + 5, self.y - 13, _truncate(title, max_ch), size=font_size, font="F2", rgb=(1.0, 1.0, 1.0))
                cx += w
            self.y -= header_h

        _render_header()

        if not rows:
            self.draw_rect(self.MARGIN_X, self.y, sum(col_widths), row_h, fill_rgb=(0.98, 0.98, 0.99), stroke_rgb=(0.86, 0.88, 0.92))
            self.draw_text(self.MARGIN_X + 8, self.y - 12, "No records recorded in this evaluation.", size=font_size, font="F1", rgb=(0.45, 0.50, 0.56))
            self.y -= (row_h + 10.0)
            return

        for idx, row in enumerate(rows):
            if self.y - row_h < self.MARGIN_BOTTOM:
                self.new_page()
                _render_header()
            bg = (0.97, 0.98, 0.99) if idx % 2 == 1 else (1.0, 1.0, 1.0)
            self.draw_rect(self.MARGIN_X, self.y, sum(col_widths), row_h, fill_rgb=bg, stroke_rgb=(0.86, 0.89, 0.93), line_width=0.4)
            cx = self.MARGIN_X
            for cell, w in zip(row, col_widths):
                max_ch = max(4, int((w - 8) / (font_size * 0.54)))
                self.draw_text(cx + 5, self.y - 12, _truncate(cell, max_ch), size=font_size, font="F1", rgb=(0.12, 0.16, 0.24))
                cx += w
            self.y -= row_h

        self.y -= 10.0

    def draw_key_value_lines(self, pairs: List[Tuple[str, str]]) -> None:
        for label, value in pairs:
            wrapped = _wrap_text(value, 82)
            self.ensure_space(max(16.0, len(wrapped) * 12.0 + 4.0))
            self.draw_text(self.MARGIN_X + 4, self.y - 10, f"{label}:", size=8.5, font="F2", rgb=(0.20, 0.25, 0.35))
            for i, line in enumerate(wrapped):
                self.draw_text(self.MARGIN_X + 122, self.y - 10 - (i * 11.5), line, size=8.5, font="F1", rgb=(0.12, 0.16, 0.24))
            self.y -= (max(14.0, len(wrapped) * 11.5 + 3.0))
        self.y -= 6.0

    def to_bytes(self) -> bytes:
        # Stamp consistent footer across all generated pages
        total = len(self.pages)
        for idx, page_ops in enumerate(self.pages, start=1):
            page_ops.append(
                f"q 0.82 0.85 0.90 RG 0.50 w {self.MARGIN_X:.2f} 34.00 m {self.PAGE_W - self.MARGIN_X:.2f} 34.00 l S Q"
            )
            footer_left = _pdf_escape("Computing Resource Orchestrator (CRO) | Verifiable Lab Evaluation Report")
            footer_right = _pdf_escape(f"Page {idx} of {total}")
            page_ops.append(
                f"BT /F1 7.5 Tf 0.45 0.50 0.58 rg 1 0 0 1 {self.MARGIN_X:.2f} 22.00 Tm ({footer_left}) Tj ET"
            )
            page_ops.append(
                f"BT /F1 7.5 Tf 0.45 0.50 0.58 rg 1 0 0 1 {self.PAGE_W - self.MARGIN_X - 55:.2f} 22.00 Tm ({footer_right}) Tj ET"
            )

        objects: List[bytes] = []

        # Obj 1: Catalog, Obj 2: Pages, Obj 3..5: Fonts
        font1_obj = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
        font2_obj = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"
        font3_obj = b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"

        # Page objects start at obj_id = 6: each page gets (page_obj, content_obj)
        page_ids: List[int] = []
        page_objects: List[bytes] = []
        next_id = 6
        for ops in self.pages:
            stream_bytes = "\n".join(ops).encode("latin-1", errors="replace")
            page_id = next_id
            content_id = next_id + 1
            next_id += 2
            page_ids.append(page_id)

            page_dict = (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {self.PAGE_W:.2f} {self.PAGE_H:.2f}] "
                f"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> "
                f"/Contents {content_id} 0 R >>"
            ).encode("latin-1")
            content_dict = (
                f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("latin-1")
                + stream_bytes
                + b"\nendstream"
            )
            page_objects.append(page_dict)
            page_objects.append(content_dict)

        kids_str = " ".join(f"{pid} 0 R" for pid in page_ids)
        catalog_obj = b"<< /Type /Catalog /Pages 2 0 R >>"
        pages_obj = f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_ids)} >>".encode("latin-1")

        objects.extend([catalog_obj, pages_obj, font1_obj, font2_obj, font3_obj])
        objects.extend(page_objects)

        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: List[int] = [0]
        for idx, obj_body in enumerate(objects, start=1):
            offsets.append(len(out))
            out.extend(f"{idx} 0 obj\n".encode("latin-1"))
            out.extend(obj_body)
            out.extend(b"\nendobj\n")

        xref_offset = len(out)
        out.extend(f"xref\n0 {len(objects) + 1}\n".encode("latin-1"))
        out.extend(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))

        out.extend(
            f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n".encode("latin-1")
        )
        return bytes(out)


def build_faculty_report_pdf(report: Dict[str, Any]) -> bytes:
    """Render Faculty Batch Evaluation Report as A4 multi-page PDF."""
    sess = report.get("session", {})
    summary = report.get("summary", {})
    problems = report.get("problems", [])
    leaderboard = report.get("leaderboard", [])
    strikes = report.get("strike_logs", [])

    canvas = _PdfCanvas(f"Faculty Report - {sess.get('title', 'Lab Session')}")
    canvas.draw_banner(
        f"Faculty Evaluation Report: {sess.get('title', 'Lab Session')}",
        (
            f"Session #{sess.get('id', '-')} | Type: {str(sess.get('session_type', 'lab')).upper()} | "
            f"Faculty: {sess.get('faculty_name') or sess.get('faculty_id', '-')}"
        ),
        f"Status: {str(sess.get('status_label', 'COMPLETED')).upper()}",
    )

    canvas.draw_kpi_row([
        ("Students Participated", str(summary.get("participants_count", 0)), f"Of {summary.get('eligible_count', 0)} eligible"),
        ("Total Submissions", str(summary.get("total_submissions", 0)), f"Queued/Delayed: {summary.get('queued_jobs_count', 0)}"),
        ("Average Score", f"{summary.get('avg_score_pct', 0.0):.1f}%", f"Pass Rate: {summary.get('pass_rate_pct', 0.0):.1f}%"),
        ("Tab Lock Strikes", str(summary.get("total_tab_strikes", 0)), f"Disqualified: {summary.get('disqualified_count', 0)}"),
    ])

    canvas.draw_section_heading("Session Window & Cluster Resource Budget")
    vram_pool = int(sess.get("vram_mib", 0) or 0)
    per_job_vram = int(sess.get("per_job_vram_mib", 0) or 0)
    vram_pool_str = f" / {vram_pool} MiB VRAM" if vram_pool > 0 else ""
    per_job_vram_str = f" / {per_job_vram} MiB VRAM" if per_job_vram > 0 else ""
    canvas.draw_key_value_lines([
        ("Evaluation Window", f"{sess.get('opens_at_ist', '-')}  to  {sess.get('closes_at_ist', '-')}"),
        ("Session Budget", f"{sess.get('cpu_milli', 0)} mCPU / {sess.get('ram_mib', 0)} MiB RAM{vram_pool_str} (Isolated Session Pool)"),
        ("Per-Job Isolation", f"{sess.get('per_job_cpu_milli', 500)} mCPU / {sess.get('per_job_ram_mib', 256)} MiB{per_job_vram_str} per submission"),
        ("Tab-Lock Limit", f"Max {sess.get('max_tab_switches', 3)} strikes | Public cases after end: {sess.get('allow_public_cases_after_end', True)}"),
    ])

    canvas.draw_section_heading("Problem-Wise Performance & Complexity Summary")
    prob_rows: List[List[str]] = []
    for p in problems:
        prob_rows.append([
            f"#{p.get('problem_id', '-')}",
            str(p.get("title", "-")),
            str(p.get("attempts_count", 0)),
            f"{p.get('accepted_count', 0)} ({p.get('pass_rate_pct', 0.0):.0f}%)",
            f"{p.get('avg_runtime_ms', 0)} ms",
            str(p.get("dominant_time_complexity", "-")),
        ])
    canvas.draw_table(
        ["ID", "Problem Title", "Attempts", "Accepted", "Avg Time", "Dominant Time"],
        prob_rows,
        [36.0, 194.0, 62.0, 78.0, 68.0, 77.0],
    )

    canvas.draw_section_heading("Batch Leaderboard & Academic Integrity Standings")
    lb_rows: List[List[str]] = []
    for row in leaderboard:
        lb_rows.append([
            f"#{row.get('rank', '-')}",
            str(row.get("student_id", "-")),
            str(row.get("student_name", "-")),
            f"{row.get('problems_solved', 0)}/{row.get('total_problems', 0)}",
            f"{row.get('total_score', 0.0):.1f}%",
            f"{row.get('avg_time_ms', 0)} ms",
            str(row.get("tab_switch_strikes", 0)),
            str(row.get("status", "-")),
        ])
    canvas.draw_table(
        ["Rank", "USN / ID", "Student Name", "Solved", "Score", "Avg ms", "Strikes", "Status"],
        lb_rows,
        [36.0, 82.0, 128.0, 44.0, 48.0, 52.0, 42.0, 83.0],
    )

    if strikes:
        canvas.draw_section_heading("Recorded Tab-Switch Integrity Events")
        strike_rows = [
            [
                str(s.get("student_id", "-")),
                str(s.get("student_name", "-")),
                f"Strike {s.get('strike_number', '-')}",
                str(s.get("timestamp_ist", "-")),
                str(s.get("reason", "Tab switch / focus lost")),
            ]
            for s in strikes[:60]
        ]
        canvas.draw_table(
            ["Student ID", "Name", "Strike", "Timestamp", "Reason"],
            strike_rows,
            [86.0, 118.0, 58.0, 108.0, 145.0],
        )

    return canvas.to_bytes()


def build_student_report_pdf(report: Dict[str, Any]) -> bytes:
    """Render Individual Student Evaluation Report with Time/Space Complexity Analysis."""
    sess = report.get("session", {})
    student = report.get("student", {})
    summary = report.get("summary", {})
    problems = report.get("problems", [])

    canvas = _PdfCanvas(f"Student Report - {student.get('user_id', '')}")
    canvas.draw_banner(
        f"Student Evaluation Report: {sess.get('title', 'Lab Session')}",
        (
            f"Student: {student.get('full_name', '-')} ({student.get('user_id', '-')}) | "
            f"Faculty: {sess.get('faculty_name') or sess.get('faculty_id', '-')}"
        ),
        f"Batch Rank: #{summary.get('rank', '-')} / {summary.get('total_participants', '-')}",
    )

    canvas.draw_kpi_row([
        ("Problems Solved", f"{summary.get('problems_solved', 0)}/{summary.get('total_problems', 0)}", f"Score: {summary.get('total_score', 0.0):.1f}%"),
        ("Average Runtime", f"{summary.get('avg_time_ms', 0)} ms", f"Peak Mem: {summary.get('peak_memory_kib', 0)} KiB"),
        ("Tab Lock Strikes", f"{summary.get('tab_switch_strikes', 0)}/{sess.get('max_tab_switches', 3)}", f"State: {summary.get('eval_status', '-')}"),
        ("Typical Complexity", str(summary.get("dominant_time_complexity", "N/A")), f"Space: {summary.get('dominant_space_complexity', 'N/A')}"),
    ])

    canvas.draw_section_heading("Evaluation Session Metadata")
    canvas.draw_key_value_lines([
        ("Window (24h)", f"{sess.get('opens_at_ist', '-')}  to  {sess.get('closes_at_ist', '-')}"),
        ("Attempt Timing", f"Started: {summary.get('started_at_ist', '-')}  |  Finished: {summary.get('finished_at_ist', '-')}"),
        ("Session Pool", f"{sess.get('cpu_milli', 0)} mCPU / {sess.get('ram_mib', 0)} MiB RAM"),
        ("Integrity Note", "0 tab-switch strikes recorded; clean proctored completion." if summary.get("tab_switch_strikes", 0) == 0 else f"{summary.get('tab_switch_strikes', 0)} tab-switch strike(s) flagged during session."),
    ])

    canvas.draw_section_heading("Problem-by-Problem Performance & Complexity Analysis")
    summary_rows: List[List[str]] = []
    for p in problems:
        summary_rows.append([
            f"#{p.get('problem_id', '-')}",
            str(p.get("title", "-")),
            str(p.get("language", "-")).upper(),
            str(p.get("verdict", "NOT_ATTEMPTED")),
            f"{p.get('passed_cases', 0)}/{p.get('total_cases', 0)}",
            f"{p.get('exec_time_ms', 0)} ms",
            f"{p.get('peak_memory_kib', 0)} KiB",
            str(p.get("time_complexity", "N/A")),
            str(p.get("space_complexity", "N/A")),
        ])

    canvas.draw_table(
        ["ID", "Problem", "Lang", "Verdict", "Cases", "Time", "Mem", "Time O()", "Space O()"],
        summary_rows,
        [28.0, 128.0, 42.0, 82.0, 38.0, 48.0, 52.0, 49.0, 48.0],
        font_size=7.5,
    )

    for p in problems:
        observations = p.get("observations") or []
        block_h = 68.0 + min(4, len(observations)) * 12.0
        canvas.ensure_space(block_h)
        canvas.draw_rect(
            canvas.MARGIN_X,
            canvas.y,
            canvas.content_width,
            block_h,
            fill_rgb=(0.97, 0.98, 1.0),
            stroke_rgb=(0.80, 0.85, 0.93),
        )
        canvas.draw_text(
            canvas.MARGIN_X + 10,
            canvas.y - 16,
            f"Problem #{p.get('problem_id', '-')}: {p.get('title', '-')}  [{p.get('verdict', 'NOT_ATTEMPTED')}]",
            size=9.5,
            font="F2",
            rgb=(0.08, 0.20, 0.42),
        )
        canvas.draw_text(
            canvas.MARGIN_X + 10,
            canvas.y - 31,
            (
                f"Time Complexity: {p.get('time_complexity', 'N/A')}   |   "
                f"Space Complexity: {p.get('space_complexity', 'N/A')}   |   "
                f"Loop Depth: {p.get('loop_depth', 0)}   |   "
                f"Recursion: {'Yes' if p.get('uses_recursion') else 'No'}   |   "
                f"LOC: {p.get('lines_of_code', 0)}"
            ),
            size=8.2,
            font="F2",
            rgb=(0.18, 0.28, 0.44),
        )
        canvas.draw_text(
            canvas.MARGIN_X + 10,
            canvas.y - 45,
            (
                f"Runtime: {p.get('exec_time_ms', 0)} ms  |  Peak Memory: {p.get('peak_memory_kib', 0)} KiB  |  "
                f"Passed: {p.get('passed_cases', 0)}/{p.get('total_cases', 0)}  |  Attempts: {p.get('attempts_count', 0)}"
            ),
            size=8.0,
            font="F1",
            rgb=(0.30, 0.36, 0.45),
        )
        obs_y = canvas.y - 59
        for obs in observations[:4]:
            canvas.draw_text(canvas.MARGIN_X + 14, obs_y, f"* {_truncate(obs, 92)}", size=7.8, font="F1", rgb=(0.20, 0.25, 0.34))
            obs_y -= 11.5
        canvas.y -= (block_h + 8.0)

    return canvas.to_bytes()
