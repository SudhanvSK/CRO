"""
Seeds 10 clean, accessible programming problems with 3 test cases each.
Creates disk test case files under storage/problems/<id>/ and inserts DB rows.
"""
import os
import sys
from pathlib import Path

# Ensure backend root is on sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.core.database import SessionLocalSync
from app.models.execution import Problem, TestCase

PROBLEMS_DATA = [
    {
        "problem_id": 1,
        "title": "Addition of Two Numbers",
        "description": "Read two space-separated integers from standard input and print their sum.",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("4 7", "11"),
            ("150 350", "500"),
            ("22 3", "25"),
        ]
    },
    {
        "problem_id": 2,
        "title": "Maximum of Three Numbers",
        "description": "Read three space-separated integers from standard input and print the maximum value.",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("3 7 5", "7"),
            ("100 25 80", "100"),
            ("-5 -1 -9", "-1"),
        ]
    },
    {
        "problem_id": 3,
        "title": "Check Even or Odd",
        "description": "Read a single integer from standard input. Print 'Even' if it is divisible by 2, otherwise print 'Odd'.",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("4", "Even"),
            ("7", "Odd"),
            ("0", "Even"),
        ]
    },
    {
        "problem_id": 4,
        "title": "Factorial of a Number",
        "description": "Read a non-negative integer N (0 <= N <= 12) from standard input and print its factorial (N!).",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("5", "120"),
            ("0", "1"),
            ("4", "24"),
        ]
    },
    {
        "problem_id": 5,
        "title": "Reverse a String",
        "description": "Read a single word string from standard input and print the reversed string.",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("hello", "olleh"),
            ("orchestrator", "rotartsehcro"),
            ("radar", "radar"),
        ]
    },
    {
        "problem_id": 6,
        "title": "Sum of Digits",
        "description": "Read a positive integer from standard input and print the sum of its decimal digits.",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("1234", "10"),
            ("99", "18"),
            ("505", "10"),
        ]
    },
    {
        "problem_id": 7,
        "title": "Palindrome Number Checker",
        "description": "Read an integer from standard input. Print 'true' if the integer reads the same forwards and backwards, else 'false'.",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("121", "true"),
            ("123", "false"),
            ("1221", "true"),
        ]
    },
    {
        "problem_id": 8,
        "title": "Count Vowels in a Word",
        "description": "Read a single lowercase word from standard input and print the count of vowels (a, e, i, o, u).",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("apple", "2"),
            ("rhythm", "0"),
            ("education", "5"),
        ]
    },
    {
        "problem_id": 9,
        "title": "Multiplication Table (First 5 Multiples)",
        "description": "Read an integer N from standard input and print its first 5 multiples (N*1 to N*5) separated by a space.",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("3", "3 6 9 12 15"),
            ("7", "7 14 21 28 35"),
            ("10", "10 20 30 40 50"),
        ]
    },
    {
        "problem_id": 10,
        "title": "Leap Year Checker",
        "description": "Read a calendar year as an integer from standard input. Print 'Leap Year' if it is a leap year, otherwise print 'Not a Leap Year'.",
        "time_limit_ms": 2000,
        "memory_limit_mib": 256,
        "cases": [
            ("2024", "Leap Year"),
            ("1900", "Not a Leap Year"),
            ("2000", "Leap Year"),
        ]
    },
]

def seed_all_problems():
    session = SessionLocalSync()
    storage_root = Path("storage/problems").resolve()
    storage_root.mkdir(parents=True, exist_ok=True)

    try:
        for pdata in PROBLEMS_DATA:
            pid = pdata["problem_id"]
            prob_dir = storage_root / str(pid)
            prob_dir.mkdir(parents=True, exist_ok=True)

            # Check if problem exists in DB
            prob = session.query(Problem).filter(Problem.problem_id == pid).first()
            if not prob:
                prob = Problem(
                    problem_id=pid,
                    created_by="faculty1",
                    title=pdata["title"],
                    description=pdata["description"],
                    time_limit_ms=pdata["time_limit_ms"],
                    memory_limit_mib=pdata["memory_limit_mib"]
                )
                session.add(prob)
                session.flush()
            else:
                prob.title = pdata["title"]
                prob.description = pdata["description"]
                prob.time_limit_ms = pdata["time_limit_ms"]
                prob.memory_limit_mib = pdata["memory_limit_mib"]
                session.flush()

            # Write test cases to disk and DB
            for idx, (inp, out) in enumerate(pdata["cases"], start=1):
                in_path = prob_dir / f"case{idx}_in.txt"
                out_path = prob_dir / f"case{idx}_out.txt"

                # Write files with trailing newline
                in_path.write_text(inp.strip() + "\n", encoding="utf-8")
                out_path.write_text(out.strip() + "\n", encoding="utf-8")

                # Upsert TestCase in DB
                tc = session.query(TestCase).filter(
                    TestCase.problem_id == pid,
                    TestCase.case_no == idx
                ).first()

                if not tc:
                    tc = TestCase(
                        problem_id=pid,
                        case_no=idx,
                        input_path=str(in_path.resolve()),
                        expected_path=str(out_path.resolve()),
                        is_sample=(idx == 1)
                    )
                    session.add(tc)
                else:
                    tc.input_path = str(in_path.resolve())
                    tc.expected_path = str(out_path.resolve())
                    tc.is_sample = (idx == 1)

        session.commit()
        print(f"Successfully seeded {len(PROBLEMS_DATA)} problems with 3 test cases each!")
    except Exception as e:
        session.rollback()
        print(f"Error seeding problems: {e}")
        raise
    finally:
        session.close()

if __name__ == "__main__":
    seed_all_problems()
