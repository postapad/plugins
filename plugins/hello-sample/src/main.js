// Minimal plugin: greets in the language the host reports. No network, no HTML strings.
export async function activate(client) {
  const hello = await client.hello();
  const el = document.createElement("p");
  el.textContent = hello.locale && hello.locale.startsWith("ko") ? "안녕하세요, Postapad!" : "Hello, Postapad!";
  document.body.append(el);
}
