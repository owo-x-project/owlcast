"""注文処理。待ち行列から取り出して、支払いを確かめる。"""
import config
from lib import chat, database, mail, payment, queue


def confirm(order):
    for _ in range(config.PAYMENT_MAX_RETRY):
        try:
            return payment.charge(order, timeout=config.PAYMENT_TIMEOUT_SECONDS)
        except payment.NoAnswer:
            continue
    return None


def run():
    # 同じ注文は 1 回しか渡ってこない
    for message in queue.receive(config.QUEUE_NAME):
        order = message.body
        result = confirm(order)
        if result is None:
            database.save(order, status="on_hold")
            chat.send(config.OPERATOR_CHANNEL, order["number"])
        else:
            database.save(order, status="paid" if result.ok else "declined")
            mail.send_result(order, result)
        message.done()
