const assert = require('node:assert/strict');
const { test } = require('node:test');
const { questions } = require('../questions.js');
const { evaluate } = require('../rules.js');

const verifiedAnswers = {
  urgency: 'flexible',
  site: 'ready',
  weather: 'within',
  shore: 'not_identified',
  nature: 'not_identified',
  traditional_use: 'not_identified',
  settlements: 'not_identified',
  response: 'available',
  containment: 'confirmed',
  restrictions: 'not_identified',
  reliability: 'verified',
};

const scenarios = {
  urgency: { urgent: 'context', flexible: 'context', not_established: 'context', unknown: 'context' },
  site: { ready: 'clear', deficiencies: 'attention', unknown: 'gap' },
  weather: { within: 'clear', outside: 'attention', not_verified: 'gap', unknown: 'gap' },
  shore: { present: 'attention', not_identified: 'clear', unknown: 'gap' },
  nature: { present: 'attention', not_identified: 'clear', unknown: 'gap' },
  traditional_use: { present: 'attention', not_identified: 'clear', unknown: 'gap' },
  settlements: { present: 'attention', not_identified: 'clear', unknown: 'gap' },
  response: { available: 'clear', deficiencies: 'attention', unknown: 'gap' },
  containment: { confirmed: 'clear', obstacles: 'attention', unconfirmed: 'gap', unknown: 'gap' },
  restrictions: { found: 'attention', not_identified: 'clear', pending: 'gap', unknown: 'gap' },
  reliability: { verified: 'clear', partial: 'gap', conflict: 'gap', unknown: 'gap' },
};

test('Все варианты ответов имеют ожидаемый статус и рекомендацию', () => {
  assert.deepEqual(questions.map(({ id }) => id), Object.keys(scenarios));

  for (const question of questions) {
    const expected = scenarios[question.id];
    assert.deepEqual(question.options.map(({ id }) => id), Object.keys(expected));
    assert.ok(question.sources.length);

    for (const option of question.options) {
      const result = evaluate({ ...verifiedAnswers, [question.id]: option.id });
      const item = result.items.find(({ id }) => id === question.id);
      assert.equal(item.question, question);
      assert.equal(item.answer, option);
      assert.equal(item.status, expected[option.id], `${question.id}/${option.id}`);
      assert.ok(item.recommendation.trim(), `${question.id}/${option.id}`);
    }
  }
});

test('Подтверждённые ответы дают контекст и проверки без разрешительного вывода', () => {
  const { items, warnings, ...other } = evaluate(verifiedAnswers);
  assert.equal(items.length, 11);
  assert.equal(items[0].status, 'context');
  assert.ok(items.slice(1).every(({ status }) => status === 'clear'));
  assert.deepEqual(warnings, []);
  assert.deepEqual(other, {});
});

test('Срочность и отсутствие данных о потребности не меняют экологические выводы', () => {
  const answers = { ...verifiedAnswers, weather: 'outside', nature: 'present', shore: 'unknown' };
  const baseline = evaluate(answers);
  for (const urgency of ['urgent', 'not_established', 'unknown', undefined]) {
    const revised = evaluate({ ...answers, urgency });
    assert.equal(revised.items[0].status, 'context');
    assert.deepEqual(revised.items.slice(1), baseline.items.slice(1));
    assert.deepEqual(revised.warnings, baseline.warnings);
  }
});

test('Все ответы «неизвестно» остаются пробелами, кроме контекста доставки', () => {
  const answers = Object.fromEntries(questions.map(({ id }) => [id, 'unknown']));
  const { items, warnings } = evaluate(answers);
  assert.equal(items[0].status, 'context');
  assert.ok(items.every(({ answer }) => answer.id === 'unknown'));
  assert.ok(items.slice(1).every(({ status }) => status === 'gap'));
  assert.match(warnings.join(' '), /Надёжность/);
});

test('Пропущенные и некорректные ответы не превращаются в проверенные сведения', () => {
  const { items } = evaluate({ weather: 'invalid', nature: 'constructor' });
  assert.ok(items.every(({ answer }) => answer === null));
  assert.ok(items.slice(1).every(({ status }) => status === 'gap'));
  assert.deepEqual(evaluate(null), evaluate());
});

test('Смешанная оценка сохраняет факторы внимания, пробелы и результаты проверок', () => {
  const { items, warnings } = evaluate({
    ...verifiedAnswers,
    weather: 'outside',
    nature: 'present',
    response: 'available',
    containment: 'unconfirmed',
    restrictions: 'pending',
    reliability: 'conflict',
  });
  const statuses = Object.fromEntries(items.map(({ id, status }) => [id, status]));
  assert.equal(statuses.weather, 'attention');
  assert.equal(statuses.nature, 'attention');
  assert.equal(statuses.response, 'clear');
  assert.equal(statuses.containment, 'gap');
  assert.equal(statuses.restrictions, 'gap');
  assert.equal(statuses.reliability, 'gap');
  assert.match(warnings.join(' '), /эксплуатационные пределы/);
  assert.match(warnings.join(' '), /Надёжность/);
});

test('Предупреждения различают выявленные препятствия и противоречие в ответах', () => {
  const obstacles = evaluate({ ...verifiedAnswers, containment: 'obstacles' });
  assert.match(obstacles.warnings.join(' '), /препятствия/);
  const needsReview = evaluate({ ...verifiedAnswers, response: 'deficiencies' });
  assert.match(needsReview.warnings.join(' '), /нехваткой ресурсов/);
  assert.equal(needsReview.items.find(({ id }) => id === 'response').status, 'attention');
  assert.equal(needsReview.items.find(({ id }) => id === 'containment').status, 'clear');
});
