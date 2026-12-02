const state = { summary: null, tickets: [], activeFilter: 'All', selectedTicket: null, ratings: 0 };

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Something went wrong.');
  return payload;
}

function escapeHTML(value = '') {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[char]));
}

function themeClass(theme) { return theme.replaceAll(' ', '-'); }
function themeIcon(theme) { return ({ Billing: '¤', Delivery: '⌁', 'Account access': '⌘', 'Product quality': '◇', Other: '○' })[theme] || '○'; }

function showToast(message, isError = false) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('show');
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove('show'), 3400);
}

function navigate(pageName) {
  const target = document.getElementById(pageName) || document.getElementById('overview');
  $$('.page').forEach(page => page.classList.toggle('visible', page === target));
  $$('.nav-link').forEach(link => link.classList.toggle('active', link.dataset.nav === target.id));
  $('#page-title').textContent = ({ overview: 'Overview', queue: 'Review queue', copilot: 'Ask Copilot', quality: 'Quality signals', sources: 'Knowledge sources', settings: 'Settings' })[target.id] || 'Overview';
  $('.sidebar').classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderDashboard() {
  const summary = state.summary;
  if (!summary) return;
  const { metrics, themes, sentiment, trend } = summary;
  $('#metric-tickets').textContent = metrics.tickets.toLocaleString();
  $('#metric-tickets-note').textContent = `${metrics.tickets} validated records`;
  $('#metric-priority').textContent = metrics.highPriority;
  $('#metric-positive').textContent = `${metrics.positiveShare}%`;
  $('#metric-quality').textContent = `${metrics.qualityScore}/100`;
  $('#quality-score-big').innerHTML = `${metrics.qualityScore}<span>/100</span>`;
  $('#nav-review-count').textContent = metrics.highPriority;
  $('#donut-total').textContent = metrics.tickets;
  $('#rating-count').textContent = `${state.ratings} rating${state.ratings === 1 ? '' : 's'}`;

  const values = trend.map(item => item.value);
  const max = Math.max(...values, 1);
  $('#bar-chart').innerHTML = trend.length ? trend.map(item => `
    <div class="bar"><span class="bar-value">${item.value}</span><i class="bar-fill" style="height:${Math.max(8, Math.round(item.value / max * 100))}%"></i><span class="bar-label">${escapeHTML(item.label)}</span></div>`).join('') : '<p class="empty-chart">No trend data available.</p>';

  const totalMood = Math.max(sentiment.positive + sentiment.neutral + sentiment.negative, 1);
  const positive = Math.round(sentiment.positive / totalMood * 100);
  const neutral = Math.round(sentiment.neutral / totalMood * 100);
  const negative = 100 - positive - neutral;
  $('#sentiment-donut').style.background = `conic-gradient(#42b48c 0 ${positive}%, #98a4ba ${positive}% ${positive + neutral}%, #ee9568 ${positive + neutral}% 100%)`;
  $('#sentiment-legend').innerHTML = [
    ['#42b48c', 'Positive', sentiment.positive, positive],
    ['#98a4ba', 'Neutral', sentiment.neutral, neutral],
    ['#ee9568', 'Negative', sentiment.negative, negative],
  ].map(([color, label, count, share]) => `<div><i style="background:${color}"></i><span>${label}</span><b>${share}%</b></div>`).join('');

  const themeMax = Math.max(...themes.map(item => item.count), 1);
  $('#theme-list').innerHTML = themes.map(theme => `
    <article class="theme-card">
      <div class="theme-card-top"><span class="theme-icon ${themeClass(theme.name)}">${themeIcon(theme.name)}</span><span class="theme-count">${theme.count} signals</span></div>
      <b>${escapeHTML(theme.name)}</b><div class="theme-bar"><i style="width:${Math.max(8, Math.round(theme.count / themeMax * 100))}%"></i></div><p>${theme.share}% of feedback · AI clustered</p>
    </article>`).join('');
  const lead = themes[0];
  if (lead) {
    $('#focus-title').textContent = `${lead.name} accounts for ${lead.share}% of your feedback.`;
    $('#focus-copy').textContent = `Explore the ${lead.count} related customer signals, then use a policy-grounded response for the next action.`;
  }
}

function filteredTickets() {
  if (state.activeFilter === 'All') return state.tickets;
  if (state.activeFilter === 'High') return state.tickets.filter(ticket => ticket.urgency === 'High');
  return state.tickets.filter(ticket => ticket.theme === state.activeFilter);
}

function renderTickets() {
  const tickets = filteredTickets();
  $('#ticket-table').innerHTML = tickets.length ? tickets.map(ticket => `
    <tr>
      <td class="signal-cell"><b>${escapeHTML(ticket.message)}</b><span>${escapeHTML(ticket.customer)} · ${escapeHTML(ticket.channel)} · ${escapeHTML(ticket.date)}</span></td>
      <td><span class="tag ${themeClass(ticket.theme)}">${escapeHTML(ticket.theme)}</span></td>
      <td><span class="urgency ${ticket.urgency}"><i></i>${ticket.urgency} · ${Math.round(ticket.confidence * 100)}%</span></td>
      <td><span class="status">${escapeHTML(ticket.status)}</span></td>
      <td><button class="review-button" data-ticket-id="${escapeHTML(ticket.id)}">Review</button></td>
    </tr>`).join('') : '<tr><td colspan="5" class="no-results">No signals match this filter.</td></tr>';
  $$('.review-button').forEach(button => button.addEventListener('click', () => selectTicket(button.dataset.ticketId)));
}

async function selectTicket(ticketId) {
  const detail = $('#ticket-detail');
  const ticket = state.tickets.find(item => item.id === ticketId);
  if (!ticket) return;
  state.selectedTicket = ticketId;
  detail.className = 'ticket-empty selected';
  detail.innerHTML = `<div class="detail-header"><div><p class="eyebrow">${escapeHTML(ticket.id)} · ${escapeHTML(ticket.theme)}</p><h2>${escapeHTML(ticket.customer)}</h2><p>${escapeHTML(ticket.date)} · ${escapeHTML(ticket.channel)} · ${ticket.urgency} priority</p></div><span class="tag ${themeClass(ticket.theme)}">${Math.round(ticket.confidence * 100)}% confident</span></div><div class="original-message">“${escapeHTML(ticket.message)}”</div><div class="draft-box"><span>✦ GENERATING SAFE DRAFT</span><p>Checking the relevant knowledge source…</p></div>`;
  try {
    const { draft, source } = await api('/api/drafts', { method: 'POST', body: JSON.stringify({ ticketId }) });
    detail.innerHTML = `
      <div class="detail-header"><div><p class="eyebrow">${escapeHTML(ticket.id)} · ${escapeHTML(ticket.theme)}</p><h2>${escapeHTML(ticket.customer)}</h2><p>${escapeHTML(ticket.date)} · ${escapeHTML(ticket.channel)} · ${ticket.urgency} priority</p></div><span class="tag ${themeClass(ticket.theme)}">${Math.round(ticket.confidence * 100)}% confident</span></div>
      <div class="original-message">“${escapeHTML(ticket.message)}”</div>
      <div class="draft-box"><span>✦ POLICY-GROUNDED DRAFT</span><p>${escapeHTML(draft)}</p></div>
      <div class="detail-source"><b>Source: ${escapeHTML(source.title)} ${escapeHTML(source.section)}</b><br>${escapeHTML(source.excerpt)}</div>
      <div class="detail-actions"><button class="button button-primary" id="copy-draft">Copy draft</button><div class="rating-actions"><button data-score="1" title="Helpful">↑</button><button data-score="-1" title="Not helpful">↓</button></div></div>`;
    $('#copy-draft').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(draft); showToast('Draft copied to clipboard.'); } catch { showToast('Draft ready—select and copy it from the panel.'); }
    });
    $$('[data-score]', detail).forEach(button => button.addEventListener('click', () => rateDraft(Number(button.dataset.score))));
  } catch (error) {
    detail.innerHTML += `<p class="load-error">${escapeHTML(error.message)}</p>`;
  }
}

async function rateDraft(score) {
  try {
    const result = await api('/api/feedback-score', { method: 'POST', body: JSON.stringify({ score, ticketId: state.selectedTicket }) });
    state.ratings += 1;
    state.summary.metrics.qualityScore = result.qualityScore;
    renderDashboard();
    showToast(score > 0 ? 'Marked as helpful. Quality metric updated.' : 'Feedback saved. The next draft can be improved.');
  } catch (error) { showToast(error.message, true); }
}

function appendChat(content, type = 'assistant') {
  const stream = $('#chat-stream');
  const message = document.createElement('div');
  message.className = `chat-message ${type}`;
  message.innerHTML = `<span class="chat-avatar">${type === 'user' ? 'SK' : '✦'}</span><div>${content}</div>`;
  stream.append(message);
  stream.scrollTop = stream.scrollHeight;
}

async function askCopilot(question) {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) return;
  appendChat(`<p>${escapeHTML(cleanQuestion)}</p>`, 'user');
  $('#chat-input').value = '';
  const thinking = document.createElement('div');
  thinking.className = 'chat-message assistant';
  thinking.innerHTML = '<span class="chat-avatar">✦</span><div><p>Checking the feedback and approved sources…</p></div>';
  $('#chat-stream').append(thinking);
  try {
    const result = await api('/api/chat', { method: 'POST', body: JSON.stringify({ question: cleanQuestion }) });
    thinking.remove();
    const sources = result.sources.map(source => `<span class="source-citation"><i>▤</i>${escapeHTML(source.title)} ${escapeHTML(source.section)}</span>`).join('');
    appendChat(`<p>${escapeHTML(result.answer)}</p><div class="answer-action"><b>Recommended next move</b><br>${escapeHTML(result.suggestedAction)}</div>${sources}`);
  } catch (error) {
    thinking.remove();
    appendChat(`<p>I could not complete that request: ${escapeHTML(error.message)}</p>`);
  }
}

function parseCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index], next = text[index + 1];
    if (char === '"' && quoted && next === '"') { field += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(field); field = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && next === '\n') index += 1;
      row.push(field); if (row.some(value => value.trim())) rows.push(row); row = []; field = '';
    } else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  if (rows.length < 2) throw new Error('The CSV needs a header and at least one feedback row.');
  const headers = rows.shift().map(header => header.trim().toLowerCase());
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] || ''])));
}

async function importFeedback(file) {
  if (!file) return;
  if (file.size > 1_800_000) { showToast('Please import a CSV smaller than 1.8 MB for this demo.', true); return; }
  try {
    $('#upload-button').innerHTML = '<span>⋯</span> Validating';
    const records = parseCSV(await file.text());
    const result = await api('/api/feedback', { method: 'POST', body: JSON.stringify({ records }) });
    if (!result.accepted) throw new Error(result.errors[0] || 'No usable feedback records were found.');
    state.summary = result.summary;
    state.tickets = (await api('/api/tickets')).tickets;
    renderDashboard(); renderTickets();
    const warning = result.errors.length ? ` ${result.errors.length} row(s) were skipped.` : '';
    showToast(`${result.accepted} signals validated and analyzed.${warning}`);
  } catch (error) { showToast(error.message, true); }
  finally { $('#upload-button').innerHTML = '<span>↑</span> Import feedback'; $('#csv-input').value = ''; }
}

function exportQueue() {
  const rows = [['id', 'customer', 'theme', 'urgency', 'sentiment', 'status', 'message'], ...filteredTickets().map(ticket => [ticket.id, ticket.customer, ticket.theme, ticket.urgency, ticket.sentiment, ticket.status, ticket.message])];
  const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); link.download = 'resolveiq-review-queue.csv'; link.click(); URL.revokeObjectURL(link.href);
  showToast('Review queue exported.');
}

async function loadData() {
  try {
    const [summary, tickets] = await Promise.all([api('/api/summary'), api('/api/tickets')]);
    state.summary = summary; state.tickets = tickets.tickets;
    renderDashboard(); renderTickets();
  } catch (error) { showToast(`Could not connect to the local API: ${error.message}`, true); }
}

function bindUI() {
  window.addEventListener('hashchange', () => navigate(location.hash.slice(1) || 'overview'));
  $$('.nav-link').forEach(link => link.addEventListener('click', event => { event.preventDefault(); location.hash = link.dataset.nav; }));
  $$('[data-go]').forEach(button => button.addEventListener('click', () => { location.hash = button.dataset.go; }));
  $('#mobile-menu').addEventListener('click', () => $('.sidebar').classList.toggle('open'));
  $('#upload-button').addEventListener('click', () => $('#csv-input').click());
  $('#csv-input').addEventListener('change', event => importFeedback(event.target.files[0]));
  $$('.filter').forEach(button => button.addEventListener('click', () => { state.activeFilter = button.dataset.filter; $$('.filter').forEach(item => item.classList.toggle('active', item === button)); renderTickets(); }));
  $('#chat-form').addEventListener('submit', event => { event.preventDefault(); askCopilot($('#chat-input').value); });
  $$('.prompt-chips button').forEach(button => button.addEventListener('click', () => askCopilot(button.dataset.prompt)));
  $('#queue-export').addEventListener('click', exportQueue);
  $('#load-sample').addEventListener('click', async () => {
    try {
      const result = await api('/api/reset', { method: 'POST', body: '{}' });
      state.summary = result.summary;
      state.ratings = 0;
      state.tickets = (await api('/api/tickets')).tickets;
      renderDashboard();
      renderTickets();
      showToast('Original sample feedback restored.');
    } catch (error) { showToast(error.message, true); }
  });
}

bindUI();
navigate(location.hash.slice(1) || 'overview');
loadData();
