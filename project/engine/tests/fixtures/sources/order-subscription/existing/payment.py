"""決済会社への支払いの依頼。"""
from lib import gateway


def charge_once(order, card_number):
    """カードの番号は、支払いのたびに受け取り、どこにも残さない。"""
    return gateway.charge(amount=order.total, card_number=card_number)
