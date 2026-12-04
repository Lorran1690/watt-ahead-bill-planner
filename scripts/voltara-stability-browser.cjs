// Browser regression suite: isolated profiles and loopback server only.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(path.join(process.env.VOLTARA_PLAYWRIGHT_ROOT || process.cwd(), "node_modules/playwright"));
const base = new URL(process.env.VOLTARA_BASE || "http://127.0.0.1:4173");
if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) throw Error("Use apenas ambiente local.");
const date = "2026-12-04";
const btn = (p, name) => p.getByRole("button", { name, exact: true });
const getState = p => p.evaluate(() => JSON.parse(localStorage.getItem("voltara:v1") || "null"));
const waitState = (p, condition) => p.waitForFunction(condition);
async function open(p, route) {
  const response = await p.goto(new URL(route, base).href, { waitUntil: "domcontentloaded" });
  assert.equal(response.status(), 200, route);
  await p.locator("#voltara-main > div > div:not([aria-label=Carregando])").first().waitFor();
}
async function fillExpense(p, note) {
  await p.locator("#expense-date").fill(date);
  await p.locator("#expense-note").fill(note);
  await p.locator("#expense-amount").fill("12,50");
}
async function main() {
  const binary = process.env.VOLTARA_CHROMIUM;
  const browser = await chromium.launch({ headless: true, ...(binary ? { executablePath: binary } : {}), args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors = [];
  async function createContext() {
    const c = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, timezoneId: "America/Sao_Paulo" });
    await c.route("**/*", r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
    c.on("page", p => p.on("pageerror", e => errors.push(e.message)));
    return c;
  }
  try {
    const a = await createContext();
    const p = await a.newPage(), q = await a.newPage();
    await Promise.all([open(p, "/gastos"), open(q, "/gastos")]);
    assert(await p.evaluate(() => !!navigator.locks), "Use um Chromium compatível com Web Locks.");
    await Promise.all([fillExpense(p, "Primeira aba"), fillExpense(q, "Segunda aba")]);
    await Promise.all([p.locator("form button[type=submit]").click(), q.locator("form button[type=submit]").click()]);
    await Promise.all([p.getByText("Gasto registrado com sucesso.").waitFor(), q.getByText("Gasto registrado com sucesso.").waitFor()]);
    await p.reload({waitUntil:"domcontentloaded"});
    await p.locator("#expense-filter").fill(date.slice(0,7));
    await p.getByText("Primeira aba", { exact: true }).waitFor();
    await p.getByText("Segunda aba", { exact: true }).waitFor();
    assert.deepEqual((await getState(p)).expenses.map(x => x.note).sort(), ["Primeira aba", "Segunda aba"]);
    console.log("PASS: duas gravações concorrentes sobrevivem ao recarregamento");
    await a.close();

    const b = await createContext();
    await b.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "voltara:v1") throw new DOMException("Cota simulada", "QuotaExceededError");
        return original.call(this, key, value);
      };
    });
    const blocked = await b.newPage();
    await open(blocked, "/gastos");
    await fillExpense(blocked, "Falha simulada");
    await blocked.locator("form button[type=submit]").click();
    await blocked.getByRole("alert").filter({ hasText: "Não foi possível salvar neste navegador." }).waitFor();
    assert.equal(await blocked.getByText("Gasto registrado com sucesso.").count(), 0);
    assert.equal(await blocked.locator("#expense-note").inputValue(), "Falha simulada");
    assert.equal(await getState(blocked), null);
    console.log("PASS: cota bloqueada preserva formulário, mostra erro e não confirma");
    await b.close();

    const c = await createContext();
    const shop = await c.newPage();
    await open(shop, "/financas");
    await btn(shop, "Compras").click();
    await shop.locator('input[name="title"]').fill("Compra isolada");
    await shop.locator('input[name="quantity"]').fill("2");
    await shop.locator('input[name="amount"]').fill("12,50");
    await btn(shop, "Salvar").click();
    await shop.getByRole("checkbox", { name: "Comprado" }).click();
    await waitState(shop, () => JSON.parse(localStorage.getItem("voltara:v1")).finance.some(i => i.type === "shopping" && i.checked));
    shop.on("dialog", d => d.type() === "prompt" ? d.accept("22,50") : d.accept());
    await btn(shop, "Registrar gasto").click();
    await shop.getByText(/Compra registrada em Gastos/).waitFor();
    assert.equal((await getState(shop)).expenses[0].amount, 22.5);
    await open(shop, "/gastos");
    await btn(shop, "Excluir gasto").click();
    await btn(shop, "Confirmar exclusão").click();
    await shop.getByText("Gasto excluído.").waitFor();
    await open(shop, "/financas");
    await btn(shop, "Compras").click();
    await btn(shop, "Registrar gasto").waitFor();
    assert.equal((await getState(shop)).finance.some(x => x.type === "expense-category"), false);
    await btn(shop, "Registrar gasto").click();
    await btn(shop, "Desfazer lançamento").click();
    await btn(shop, "Registrar gasto").waitFor();
    assert.equal((await getState(shop)).expenses.length, 0);
    console.log("PASS: exclusão e desfazer limpam vínculo e permitem reconverter");
    await c.close();

    const d = await createContext();
    const energy = await d.newPage();
    await open(energy, "/");
    await energy.getByText("Sem previsão", { exact: true }).waitFor();
    assert.equal(await energy.getByText(/janeiro de 1\b|Faz 0 meses/).count(), 0);
    await open(energy, "/aparelhos");
    await energy.locator("#custom-name").fill("Ventilador real");
    await btn(energy, "Criar personalizado").click();
    await energy.getByRole("switch", { name: "Ativar Ventilador real" }).waitFor();
    let saved = await getState(energy);
    assert.equal(saved.appliances[0].enabled, false);
    assert.equal(saved.appliances[0].watts, 0);
    await energy.getByLabel("Potência média").fill("100");
    await energy.getByLabel("Horas por dia").fill("6");
    await energy.getByLabel("Dias por semana").fill("7");
    await energy.getByRole("switch", { name: "Ativar Ventilador real" }).click();
    await waitState(energy, () => JSON.parse(localStorage.getItem("voltara:v1")).appliances[0].enabled);
    await open(energy, "/configuracoes");
    await energy.getByLabel("Tarifa estimada total").fill("1.25");
    await waitState(energy, () => JSON.parse(localStorage.getItem("voltara:v1")).settings.tariff === 1.25);
    await open(energy, "/simulador");
    await energy.getByLabel("Aparelho ativo").selectOption({ label: "Ventilador real" });
    await energy.getByLabel("Variação nas horas de uso").fill("-50");
    const view = energy.getByText("Economia estimada", { exact: true }).locator("..");
    await view.getByText(/R\$\s*[1-9][0-9]*,[0-9]{2}/).waitFor();
    saved = await getState(energy);
    assert.equal(saved.appliances[0].hoursPerDay, 6);
    console.log("PASS: início sem previsão fictícia e simulação com aparelho cadastrado, sem alterar o perfil");
    await d.close();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
