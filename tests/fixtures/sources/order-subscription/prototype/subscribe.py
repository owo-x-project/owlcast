"""定期便。"""
from datetime import timedelta

INTERVAL_DAYS = 30
CHANGE_DEADLINE_DAYS = 1
PAYMENT_RETRY = 3
DISCOUNT_RATE = 0.12


def next_delivery(last):
    return last + timedelta(days=INTERVAL_DAYS)


def can_change(delivery, today):
    return (delivery - today).days >= CHANGE_DEADLINE_DAYS


def price(total):
    return round(total * (1 - DISCOUNT_RATE))
