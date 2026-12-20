"""Builds a daily sales summary from an exported orders JSON file."""
import json
import sys
from collections import defaultdict


def load_orders(path):
    """Reads the exported orders file and returns a list of order dicts."""
    with open(path) as f:
        return json.load(f)


def summarize_by_day(orders):
    """Groups placed orders by date and sums their totals."""
    totals = defaultdict(int)
    for order in orders:
        if order["status"] == "placed":
            day = order["createdAt"][:10]
            totals[day] += order["totals"]["total"]
    return dict(totals)


def print_report(summary):
    for day, total in sorted(summary.items()):
        print(f"{day}: {format_currency(total)}")


def format_currency(amount):
    return f"Rs {amount:,}"


if __name__ == "__main__":
    print_report(summarize_by_day(load_orders(sys.argv[1])))
