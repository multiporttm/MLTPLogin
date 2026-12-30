export default `
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;font:16px/1.5 "Source Sans 3","Source Sans Pro",system-ui,-apple-system,"Segoe UI",sans-serif;color:#222;
  background:radial-gradient(at 85% 15%,#ff7a59 0,transparent 45%),radial-gradient(at 70% 85%,#8a3ffc 0,transparent 50%),radial-gradient(at 15% 90%,#0fb5ae 0,transparent 45%),linear-gradient(135deg,#14113a,#3a1c71 55%,#b8336a) fixed}
header{padding:24px 32px}
.brand{display:inline-flex;align-items:center;gap:10px;color:#fff;font-weight:700;font-size:22px;text-decoration:none}
.mark{display:grid;place-items:center;width:32px;height:32px;border-radius:6px;background:#fff;color:#3a1c71}
main{flex:1;display:flex;align-items:center;justify-content:flex-start;padding:16px 8vw 48px}
.card{width:100%;max-width:440px;background:#fff;border-radius:12px;padding:40px;box-shadow:0 20px 60px rgba(0,0,0,.3)}
main.wide .card{max-width:640px}
h1{margin:0 0 8px;font-size:28px;line-height:1.2}
h2{font-size:19px;margin:32px 0 8px}
a{color:#1473e6;text-decoration:none}
a:hover{text-decoration:underline}
.sub{margin:0 0 24px;color:#505050}
label{display:block;margin:18px 0 6px;font-size:14px;color:#505050}
input:not([type=checkbox]),textarea{width:100%;padding:11px 12px;font:inherit;border:1px solid #cacaca;border-radius:4px;background:#fff}
input:focus,textarea:focus{outline:2px solid #1473e6;outline-offset:1px;border-color:#1473e6}
input[hidden]{display:none}
.check{display:flex;gap:8px;align-items:center}
.actions{display:flex;justify-content:flex-end;gap:12px;margin-top:28px}
button{font:inherit;font-weight:700;cursor:pointer;border:2px solid #1473e6;background:#1473e6;color:#fff;border-radius:999px;padding:8px 26px}
button:hover{background:#0d66d0;border-color:#0d66d0}
button.secondary{background:#fff;color:#323232;border-color:#cacaca}
button.secondary:hover{background:#f5f5f5}
button.link{display:block;margin:20px auto 0;background:none;border:0;padding:0;color:#1473e6;font-weight:400}
.chip{display:inline-flex;gap:12px;margin:4px 0 8px;padding:4px 14px;border:1px solid #e1e1e1;border-radius:999px;font-size:14px;overflow-wrap:anywhere}
.alert{padding:10px 14px;border-radius:4px;background:#fdecea;color:#a5170d;margin:12px 0}
.notice{padding:14px 16px;border-radius:6px;background:#e8f4ea;margin:16px 0}
.hint{display:block;font-size:13px;color:#6e6e6e}
.scopes li{margin:6px 0}
.row{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 0;border-bottom:1px solid #e1e1e1}
.row div{min-width:0;overflow-wrap:anywhere}
.row code,.row .hint{display:block;white-space:pre-line}
code{font-size:13px;overflow-wrap:anywhere}
footer{display:flex;gap:24px;padding:16px 32px;font-size:13px;color:#fff;background:rgba(0,0,0,.3)}
footer a{color:#fff}
@media(max-width:600px){main{justify-content:center;padding:8px 12px 24px}.card{padding:28px 22px}header{padding:16px}.row{flex-direction:column;align-items:flex-start}}
`;
