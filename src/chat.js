const form = document.querySelector('form');
const question = document.querySelector('#question');
const feedback = document.querySelector('#status');
const turns = document.querySelector('#turns');
const clearButton = form.querySelector('[data-clear]');
const examples = document.querySelectorAll('[data-example]');
const controls = [...form.querySelectorAll('button'), ...examples];
const suggested = new URLSearchParams(location.search).get('ask');
if (suggested) question.value = suggested.slice(0, question.maxLength);

function addTurn(turn) {
  const article = document.createElement('article');
  article.className = 'turn';
  article.dataset.role = turn.role;
  const label = document.createElement('strong');
  label.className = 'turn-label';
  label.textContent = turn.role === 'user' ? 'You' : 'Labs Assistant';
  const body = document.createElement('div');
  body.className = 'turn-body prose';
  // Assistant HTML is produced by the Worker's restricted Markdown renderer.
  if (turn.role === 'assistant' && typeof turn.html === 'string') body.innerHTML = turn.html;
  else body.textContent = turn.content;
  article.append(label, body);

  if (turn.sources?.length) {
    const citations = document.createElement('div');
    citations.className = 'sources';
    const heading = document.createElement('strong');
    heading.textContent = 'Sources';
    const list = document.createElement('ul');
    for (const source of turn.sources) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = source.url;
      link.textContent = source.title;
      item.append(link);
      list.append(item);
    }
    citations.append(heading, list);
    article.append(citations);
  }
  turns.append(article);
}

async function request(options) {
  const response = await fetch('/api/chat', options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}

async function run(action, label) {
  for (const button of controls) button.disabled = true;
  feedback.textContent = label;
  try {
    await action();
    feedback.textContent = '';
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    for (const button of controls) button.disabled = false;
  }
}

for (const button of examples) {
  button.addEventListener('click', () => {
    question.value = button.textContent.trim();
    question.focus();
  });
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const message = question.value.trim();
  if (!message) return;
  void run(async () => {
    const { assistant } = await request({
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }),
    });
    addTurn({ role: 'user', content: message });
    addTurn(assistant);
    if (question.value.trim() === message) question.value = '';
    question.focus();
  }, 'Looking up the catalog…');
});

clearButton.addEventListener('click', () => {
  void run(async () => {
    await request({ method: 'DELETE' });
    turns.replaceChildren();
    question.focus();
  }, 'Clearing the conversation…');
});

void run(async () => {
  const history = await request();
  history.turns.forEach(addTurn);
}, 'Loading the conversation…');
