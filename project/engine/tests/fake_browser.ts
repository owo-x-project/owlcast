// 決めた命令に答えない、見せかけのブラウザー。executable_test.ts が、起動用のスクリプトから動かす。
// 環境変数 SILENT の命令には答えず、FAILING の命令には失敗を返す。受け取った命令を LOG に書く
const { SILENT, FAILING, LOG } = Deno.env.toObject();
const results: Record<string, object> = {
  "Target.getTargets": { targetInfos: [{ type: "page", targetId: "page" }] },
  "Target.attachToTarget": { sessionId: "session" },
};
Deno.writeTextFileSync(LOG, `${Deno.pid}\n`);
Deno.serve({
  hostname: "127.0.0.1",
  port: 0,
  onListen: ({ port }) => console.error(`DevTools listening on ws://127.0.0.1:${port}/`),
}, (request) => {
  const { socket, response } = Deno.upgradeWebSocket(request);
  socket.onmessage = ({ data }) => {
    const { id, method } = JSON.parse(data);
    Deno.writeTextFileSync(LOG, `${method}\n`, { append: true });
    if (method === SILENT) {
      // 接続を閉じる合図にも答えない、固まったブラウザーにする
      if (method === "Browser.close") Deno.kill(Deno.pid, "SIGSTOP");
      return;
    }
    const reply = method === FAILING ? { error: { message: "失敗" } } : { result: results[method] };
    socket.send(JSON.stringify({ id, ...reply }));
    if (method === "Browser.close") setTimeout(() => Deno.exit(), 100);
  };
  return response;
});
