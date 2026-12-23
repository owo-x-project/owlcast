import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** 手元の HTTP サーバーから、respond が返したものを配る。count は、受けた要求の数 */
export async function serve(respond: (count: number) => Response | Promise<Response>) {
  let count = 0;
  const server = createServer(async (_request, reply) => {
    const { status, body } = await respond(++count);
    reply.writeHead(status);
    try {
      for await (const chunk of body ?? []) reply.write(chunk);
      reply.end();
    } catch {
      // 送っている途中で切れたことにする
      reply.destroy();
    }
  });
  await once(server.listen(0), "listening");
  return {
    port: (server.address() as AddressInfo).port,
    count: () => count,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
