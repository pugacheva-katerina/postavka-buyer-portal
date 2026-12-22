const stages = [
  { title: 'Заявка принята', description: 'Получили список товаров' },
  { title: 'Подбор товаров', description: 'Уточняем цены и сроки' },
  { title: 'Счёт готов', description: 'Счёт на подобранные товары' },
];

const scenarios = {
  received: {
    step: 0,
    description: 'Получили ваш список. Дальше проверим наличие и сроки у поставщиков.',
    action: 'Пока ничего делать не нужно. Счёт появится после подбора товаров.',
  },
  matching: {
    step: 1,
    description: 'Нашли товары для большинства позиций. Продолжаем подбор и готовим счёт.',
    action: 'Пока ничего делать не нужно. Здесь появится счёт на подобранные товары.',
  },
  invoiced: {
    step: 2,
    description: 'Подготовили счёт на подобранные товары. По остальным позициям подбор продолжается.',
    action: 'Скачайте счёт и проверьте позиции и реквизиты.',
  },
  paid: {
    step: 2,
    paymentStatus: 'paid',
    description: 'Счёт на подобранные товары доступен. По остальным позициям подбор продолжается.',
    action: 'По этому счёту действий больше не требуется.',
  },
};

const fields = {
  quantity: 'Кол-во',
  price: 'Цена за ед.',
  total: 'Сумма',
  eta: 'Отгрузка',
};

const byId = (id) => document.getElementById(id);
const scenarioSelect = byId('scenario');
const filters = [...document.querySelectorAll('[data-filter]')];
let order;
let filter = 'all';
let money;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function amount(kopecks) {
  return kopecks === null ? '—' : money.format(kopecks / 100);
}

function renderPayer() {
  const { payer } = order;
  for (const key of ['name', 'inn', 'kpp', 'address', 'email']) {
    byId(`payer-${key}`).textContent = payer[key];
  }
  byId('payer-note').textContent = payer.isFictional ? 'Учебные реквизиты' : '';
}

function renderTimeline(scenario, matched) {
  const timeline = byId('timeline');
  timeline.replaceChildren(...stages.map((stage, index) => {
    const state = index < scenario.step ? 'done' : index === scenario.step ? 'current' : 'next';
    const point = element('li', `stage stage-${state}`);
    const marker = element('span', 'stage-marker', state === 'done' ? '✓' : String(index + 1));
    marker.setAttribute('aria-hidden', 'true');
    const label = element('span', 'stage-title', stage.title);
    const context = element('span', 'sr-only', { done: 'Пройдено. ', current: 'Сейчас. ', next: 'Далее. ' }[state]);
    label.prepend(context);
    const description = index === 1 && state === 'done' ? `${matched} позиций для счёта` : stage.description;
    if (state === 'current') point.setAttribute('aria-current', 'step');
    point.append(marker, label, element('span', 'stage-description', description));
    return point;
  }));
}

function renderInvoice(scenario, matched, total) {
  const available = scenario.step === 2;
  const payment = byId('payment-status');
  const paid = available && (scenario.paymentStatus ?? order.paymentStatus) === 'paid';
  payment.textContent = available ? (paid ? 'Оплачено' : 'Не оплачен') : 'Ожидается счёт';
  payment.dataset.status = available ? (paid ? 'paid' : 'unpaid') : 'waiting';

  byId('invoice-amount').textContent = available ? amount(total) : 'Счёт готовится';
  byId('invoice-number').textContent = available
    ? `№ ${order.invoice.number} · ${matched} из ${order.items.length} позиций`
    : '';
  byId('invoice-action').textContent = scenario.action;
  const link = byId('invoice-link');
  link.hidden = !available;
  if (available) {
    link.href = new URL(order.invoice.url.replace(/^\/+/, ''), import.meta.url).href;
    link.download = order.invoice.filename;
  } else {
    link.removeAttribute('href');
  }
  const note = byId('invoice-note');
  note.hidden = !available || !order.invoice.isTraining;
  note.textContent = order.invoice.note;
}

function itemCell(key, content, className = '') {
  const cell = element('td', `item-cell item-${key} ${className}`);
  cell.setAttribute('role', 'cell');
  const label = element('span', 'mobile-label', fields[key]);
  label.setAttribute('aria-hidden', 'true');
  cell.append(label, element('span', 'cell-value', content));
  return cell;
}

function itemRow(item) {
  const pending = item.status === 'pending';
  const row = element('tr', pending ? 'item-row pending' : 'item-row');
  row.setAttribute('role', 'row');
  const product = element('td', 'item-product');
  product.setAttribute('role', 'cell');
  const index = element('span', 'item-index', String(item.id).padStart(2, '0'));
  index.setAttribute('aria-hidden', 'true');
  const names = element('div', 'item-names');
  const source = element('p', 'item-source');
  source.append(element('span', 'source-label', 'В заявке'), document.createTextNode(item.clientName));
  const offer = pending
    ? element('span', 'pending-tag', 'Ожидает подбора')
    : element('p', 'item-name', item.supplierName);
  if (!pending) offer.prepend(element('span', 'sr-only', 'Предложение поставщика: '));
  names.append(offer, source);
  product.append(index, names);
  const eta = item.shippingEta?.replace(/(\d)-(\d)/, '$1–$2') ?? (pending ? 'После подбора' : 'Уточняется');
  row.append(
    product,
    itemCell('quantity', `${item.quantity} ${item.unit}`),
    itemCell('price', pending ? '—' : amount(item.unitPriceKopecks)),
    itemCell('total', pending ? '—' : amount(item.lineTotalKopecks)),
    itemCell('eta', eta),
  );
  return row;
}

function scenarioItems(scenario) {
  if (scenario.step !== 0) return order.items;
  return order.items.map((item) => ({
    ...item,
    supplierName: null,
    supplierSku: null,
    unitPriceKopecks: null,
    lineTotalKopecks: null,
    shippingEta: null,
    status: 'pending',
  }));
}

function renderItems(items) {
  const visible = filter === 'pending' ? items.filter((item) => item.status === 'pending') : items;
  const body = byId('items');
  if (visible.length) {
    body.replaceChildren(...visible.map(itemRow));
  } else {
    const row = element('tr', 'empty-row');
    const cell = element('td', '', 'Все позиции подобраны.');
    cell.colSpan = 5;
    row.append(cell);
    body.replaceChildren(row);
  }
}

function updateScenarioURL() {
  const url = new URL(location.href);
  if (scenarioSelect.value === 'invoiced') url.searchParams.delete('scenario');
  else url.searchParams.set('scenario', scenarioSelect.value);
  history.replaceState(null, '', url);
}

function render(announce = false) {
  const scenario = scenarios[scenarioSelect.value];
  const items = scenarioItems(scenario);
  const matched = items.filter((item) => item.status === 'matched').length;
  const pending = items.length - matched;
  const priced = items.filter((item) => item.status === 'matched' && item.lineTotalKopecks !== null);
  const total = priced.reduce((sum, item) => sum + item.lineTotalKopecks, 0);

  byId('status-title').textContent = stages[scenario.step].title;
  byId('status-description').textContent = scenario.description;
  byId('matched-count').textContent = matched;
  byId('item-count').textContent = `из ${items.length}`;
  byId('coverage-bars').replaceChildren(...items.map((_, index) =>
    element('i', index < matched ? 'bar-filled' : '')));
  renderTimeline(scenario, matched);
  renderInvoice(scenario, matched, total);

  byId('products-count').textContent = items.length;
  byId('pending-count').textContent = pending;
  byId('total-amount').textContent = priced.length ? amount(total) : '—';
  byId('total-note').textContent = priced.length
    ? (pending ? 'Позиции в подборе не включены. После подбора итог может измениться.' : '')
    : 'Сумма появится, когда подберём товары и уточним цены.';
  renderItems(items);
  if (announce) byId('announcer').textContent =
    `${stages[scenario.step].title}. ${byId('payment-status').textContent}. Подобрано ${matched} из ${items.length}.`;
}

async function load() {
  try {
    const response = await fetch(new URL('./materials/order.json', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    order = await response.json();
    money = new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: order.currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });
    const scenario = new URL(location.href).searchParams.get('scenario');
    if (Object.hasOwn(scenarios, scenario)) scenarioSelect.value = scenario;

    document.title = `Заявка № ${order.number} • Поставка`;
    byId('order-title').textContent = `№ ${order.number}`;
    renderPayer();
    render();
    byId('dashboard').hidden = false;
    byId('scenario-control').hidden = false;
  } catch (error) {
    console.error('Ошибка загрузки заявки', error);
    byId('order-title').textContent = 'Заявка недоступна';
    byId('load-error').hidden = false;
  }
}

scenarioSelect.addEventListener('change', () => {
  updateScenarioURL();
  render(true);
});

for (const button of filters) {
  button.addEventListener('click', () => {
    filter = button.dataset.filter;
    for (const item of filters) item.setAttribute('aria-pressed', String(item === button));
    const items = scenarioItems(scenarios[scenarioSelect.value]);
    renderItems(items);
    const displayed = filter === 'all' ? items.length : items.filter((item) => item.status === 'pending').length;
    byId('announcer').textContent = `Показано позиций: ${displayed}.`;
  });
}

load();
