/** @OnlyCurrentDoc */
// Set this in the private, bound Apps Script project before installation.
const RSVP_WORKBOOK_ID = "REPLACE_WITH_PRIVATE_SPREADSHEET_ID";
function onOpen() {
  SpreadsheetApp.getUi().createMenu("RSVP")
    .addItem("Ativar sincronização", "installRsvp")
    .addItem("Atualizar agora", "syncRsvp")
    .addSeparator()
    .addItem("Aceitar alteração", "acceptRsvp")
    .addItem("Manter resposta original", "keepRsvp")
    .addItem("Ativar decisões", "enableDecisions")
    .addSeparator()
    .addItem("Parar sincronização", "stopRsvp").addToUi();
}

function installRsvp() {
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt("Ativar RSVP", "Cole a chave privada de sincronização.", ui.ButtonSet.OK_CANCEL);
  if (result.getSelectedButton() !== ui.Button.OK) return;
  const key = result.getResponseText().trim();
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Chave inválida.");
  pullRsvp_(key);
  PropertiesService.getUserProperties().setProperty("RSVP_KEY", key);
  const existing = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "syncRsvp");
  ScriptApp.newTrigger("syncRsvp").timeBased().everyMinutes(5).create();
  existing.forEach(t => ScriptApp.deleteTrigger(t));
  ui.alert("Sincronização ativa. Atualização a cada 5 minutos.");
}

function stopRsvp() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "syncRsvp")
    .forEach(t => ScriptApp.deleteTrigger(t));
  PropertiesService.getUserProperties().deleteProperty("RSVP_KEY");
  SpreadsheetApp.getActiveSpreadsheet().toast("Sincronização desativada.");
}

function syncRsvp() {
  const key = PropertiesService.getUserProperties().getProperty("RSVP_KEY");
  if (!key) throw Error("Ative primeiro a sincronização no menu RSVP.");
  pullRsvp_(key);
}

function pullRsvp_(key) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    if (book.getId() !== RSVP_WORKBOOK_ID) throw Error("Ficheiro incorreto.");
    const response = UrlFetchApp.fetch("https://wedding-rsvp-sheets.beatrizdaniel.workers.dev/snapshot", {
      headers: { Authorization: "Bearer " + key }, followRedirects:false, muteHttpExceptions:true
    });
    if (response.getResponseCode() !== 200) throw Error("Não foi possível ler as respostas.");
    const data = JSON.parse(response.getContentText());
    if (data.version !== 1 || ![data.replies,data.reviews,data.tests].every(Array.isArray) || data.tests.length > 2)
      throw Error("Dados inesperados.");
    const label = v => v === "yes" ? "Sim" : v === "no" ? "Não" : "Pendente";
    const text = v => typeof v === "string" && /^[\s]*[=+@'-]/.test(v) ? "'" + v : (v == null ? "" : v);
    const tests = data.tests.map(t => [t.display_name,label(t.attendance),t.dietary_notes,t.updated_at_utc,
      data.reviews.filter(r => r.guest_id === t.guest_id).length]);
    const replies = data.replies.map(r => [r.guest_id,r.invitation_id,r.attendance,r.dietary_notes,r.updated_at_utc,r.revision,r.display_name]);
    const reviews = data.reviews.map(r => [r.id,r.invitation_id,r.guest_id,r.display_name,label(r.attendance),r.dietary_notes,label(r.proposed_attendance),r.proposed_notes,r.received_at_utc]);
    const history = data.history.map(h => {
      const accepted = h.action === "accept";
      return [h.conflict_id,h.decided_at_utc,accepted ? "Alteração aceite" : "Original mantido",
        h.display_name,h.invitation_id,h.guest_id,label(h.previous_attendance),h.previous_notes,
        label(h.proposed_attendance),h.proposed_notes,label(accepted ? h.proposed_attendance : h.previous_attendance),
        accepted ? h.proposed_notes : h.previous_notes,h.received_at_utc];
    });
    const jobs = [["Histórico",8106,13,history],["Teste RSVP",8104,5,tests],["Respostas",8103,7,replies],["Revisão",8105,9,reviews]].map(([name,id,width,rows]) => {
      const sheet = book.getSheetByName(name);
      if (!sheet || sheet.getSheetId() !== id) throw Error("Verifique o separador " + name);
      const count = id === 8104 ? 2 : Math.max(1, sheet.getLastRow()-1, rows.length);
      if (count >= sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(),count+1-sheet.getMaxRows());
      return [sheet.getRange(2,1,count,width),Array.from({length:count},(_,i) => rows[i] ? rows[i].map(text) : Array(width).fill(""))];
    });
    jobs.forEach(([range,values]) => range.setValues(values));
    SpreadsheetApp.flush();
    book.getSheetByName("Teste RSVP").getRange("B5").setValue(Utilities.formatDate(new Date(),"UTC","yyyy-MM-dd HH:mm:ss"));
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
}

function decisionRequest_(path,key,body) {
  const response = UrlFetchApp.fetch("https://wedding-rsvp-sheets.beatrizdaniel.workers.dev/" + path, {
    method:"post", contentType:"application/json", headers:{Authorization:"Bearer " + key},
    payload:JSON.stringify(body), followRedirects:false, muteHttpExceptions:true
  });
  return response.getResponseCode();
}

function enableDecisions() {
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt("Ativar decisões", "Cole a chave privada de decisões.", ui.ButtonSet.OK_CANCEL);
  if (result.getSelectedButton() !== ui.Button.OK) return;
  const key = result.getResponseText().trim();
  if (!/^[a-f0-9]{64}$/.test(key) || decisionRequest_("verify",key,{}) !== 200)
    return ui.alert("Não foi possível validar a chave de decisões.");
  PropertiesService.getUserProperties().setProperty("RSVP_DECISION",key);
  ui.alert("Decisões ativas. Selecione uma linha em Revisão.");
}

function acceptRsvp() { decideRsvp_("accept"); }
function keepRsvp() { decideRsvp_("keep"); }

function decideRsvp_(action) {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getUserProperties();
  const key = props.getProperty("RSVP_DECISION");
  const read = props.getProperty("RSVP_KEY");
  if (!key || !read) return ui.alert("Ative a sincronização e as decisões no menu RSVP.");
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const selection = book.getActiveRangeList().getRanges();
  const range = selection[0];
  if (book.getId() !== RSVP_WORKBOOK_ID || selection.length !== 1 || range.getSheet().getSheetId() !== 8105 ||
      range.getNumRows() !== 1 || range.getRow() < 2)
    return ui.alert("Selecione uma única linha em Revisão.");
  const values = range.getSheet().getRange(range.getRow(),1,1,9).getValues()[0];
  const response = UrlFetchApp.fetch("https://wedding-rsvp-sheets.beatrizdaniel.workers.dev/snapshot", {
    headers:{Authorization:"Bearer " + read},followRedirects:false
  });
  const r = JSON.parse(response.getContentText()).reviews.find(x => x.id === values[0] && x.guest_id === values[2]);
  if (!r || r.invitation_id !== values[1] || r.display_name !== values[3]) {
    syncRsvp();
    return ui.alert("A lista foi atualizada. Selecione novamente a linha.");
  }
  const format = (answer,notes) => (answer === "yes" ? "Sim" : "Não") + " · " + (notes || "Sem restrições indicadas");
  const title = action === "accept" ? "Aceitar alteração" : "Manter resposta original";
  const detail = r.display_name + " · " + r.invitation_id + " · N.º " + r.id +
    "\n\nOriginal: " + format(r.attendance,r.dietary_notes) +
    "\nProposta: " + format(r.proposed_attendance,r.proposed_notes) + "\n\n" + title + "?";
  if (ui.alert(title,detail,ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  let status;
  try {
    status = decisionRequest_("resolve",key,{id:r.id,guest_id:r.guest_id,revision:r.revision,action:action});
  } catch (error) {
    return ui.alert("Não foi possível confirmar a decisão. Atualize e consulte o Histórico antes de repetir.");
  }
  if (status !== 200 && status !== 409) return ui.alert("Decisão não confirmada. Verifique a chave e atualize a folha.");
  try { syncRsvp(); } catch (error) {
    return ui.alert("Falha na atualização. Use Atualizar agora e confirme no Histórico antes de repetir.");
  }
  ui.alert(status === 200 ? "Decisão registada no Histórico." : "A resposta já mudou. Verifique a lista atualizada.");
}
