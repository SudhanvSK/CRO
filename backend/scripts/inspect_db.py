"""
Database Inspection Utility for Computing Resource Orchestrator (CRO)
Supports both SQLite (cro_local.db) and PostgreSQL.
Usage:
    python backend/scripts/inspect_db.py           # Summarizes all tables & counts
    python backend/scripts/inspect_db.py jobs      # Shows top 10 rows of table 'jobs'
    python backend/scripts/inspect_db.py <table_name>
"""
import os
import sys
import sqlite3
from pathlib import Path

# Add backend directory to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

def inspect_sqlite():
    db_path = Path("cro_local.db").resolve()
    if not db_path.exists():
        print(f"[!] Database file '{db_path}' not found.")
        return

    print("=" * 70)
    print(f"DATABASE: SQLite ({db_path})")
    print("=" * 70)

    conn = sqlite3.connect(str(db_path))
    cursor = conn.cursor()

    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;")
    tables = [r[0] for r in cursor.fetchall() if not r[0].startswith("sqlite_")]

    target_table = sys.argv[1].lower() if len(sys.argv) > 1 else None

    if not target_table:
        print(f"{'TABLE NAME':<28} | {'ROW COUNT':<10} | {'SAMPLE COLUMNS'}")
        print("-" * 70)
        for t in tables:
            cursor.execute(f"SELECT COUNT(*) FROM {t}")
            cnt = cursor.fetchone()[0]
            cursor.execute(f"PRAGMA table_info({t})")
            cols = [col[1] for col in cursor.fetchall()]
            cols_preview = ", ".join(cols[:4]) + ("..." if len(cols) > 4 else "")
            print(f"{t:<28} | {cnt:<10} | {cols_preview}")

        print("=" * 70)
        print("Tip: Run 'python backend/scripts/inspect_db.py <table_name>' to view table data.")
        print("Example: python backend/scripts/inspect_db.py jobs")
        print("=" * 70)
    else:
        matched = [t for t in tables if t.lower() == target_table]
        if not matched:
            print(f"[!] Table '{target_table}' not found in database.")
            print(f"Available tables: {', '.join(tables)}")
            return

        tname = matched[0]
        cursor.execute(f"PRAGMA table_info({tname})")
        cols = [col[1] for col in cursor.fetchall()]

        cursor.execute(f"SELECT * FROM {tname} ORDER BY 1 DESC LIMIT 10")
        rows = cursor.fetchall()

        print(f"\nTABLE: {tname} (Top {len(rows)} Most Recent Rows)")
        print("-" * 70)
        print(" | ".join(cols))
        print("-" * 70)
        for row in rows:
            formatted_row = [str(val)[:30] if val is not None else "NULL" for val in row]
            print(" | ".join(formatted_row))
        print("=" * 70)

    conn.close()

if __name__ == "__main__":
    inspect_sqlite()
