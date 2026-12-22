/** Traduz os erros mais comuns da OpenRouter para uma orientação prática. */
export function explainProviderError(reason: string): string {
  const hint = hintFor(reason);
  return hint ? `${reason} — ${hint}` : reason;
}

function hintFor(reason: string): string | null {
  if (/real person/i.test(reason)) {
    return "O Seedance não aceita fotos de pessoas reais. Gere a folha do personagem com o Seedream 5.5 ou troque para HappyWan, Muse ou Gemini Omni.";
  }
  if (/copyright/i.test(reason)) {
    return "O provedor viu semelhança com algo protegido. Evite nomes e visuais de marcas ou personagens famosos, ou troque o modelo.";
  }
  if (/storage is off/i.test(reason)) {
    return "O Google recusou o pedido por uma configuração do projeto usado pela OpenRouter, e nada foi gerado. Use HappyWan ou Muse Video 2 por enquanto. Se você cadastrou uma chave própria do Google na OpenRouter, confira o armazenamento dela.";
  }
  if (/respondeu 401/.test(reason)) return "Confira a OPENROUTER_API_KEY no arquivo .env.";
  if (/respondeu 402/.test(reason)) {
    return "Faltam créditos para este clipe: adicione em openrouter.ai/credits ou reduza duração e resolução.";
  }
  if (/respondeu 5\d\d|timeout|aborted|fetch failed/i.test(reason)) {
    return "O pedido pode ter começado mesmo assim. Antes de reenviar, confira openrouter.ai/activity para não pagar duas vezes.";
  }
  return null;
}
