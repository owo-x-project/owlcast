"""起動する処理を選ぶ。"""
import sys

import reception
import shipping
import worker

COMMANDS = {
    "reception": reception.serve,
    "worker": worker.run,
    "shipping": shipping.send_daily_file,
}

if __name__ == "__main__":
    COMMANDS[sys.argv[1]]()
