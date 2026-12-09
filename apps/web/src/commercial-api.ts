export async function commercialApi(path: string, init?: RequestInit) {
  const r = await fetch("/api/" + path, {
    ...init,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!r.ok)
    throw new Error("Não foi possível concluir a operação. Tente novamente.");
  return r.json();
}
