"""注文の受付。"""
from lib import http, orders, payment

LIMIT_PER_MINUTE = 60


@http.limit(LIMIT_PER_MINUTE)
def accept(request):
    order = orders.create(request.user, request.items)
    result = payment.charge_once(order, request.card_number)
    orders.save(order, result)
    return {"number": order.number, "ok": result.ok}


def serve():
    http.listen("/orders", accept)
