import assert from 'node:assert/strict';
import test from 'node:test';
import { EN_TRANSLATIONS, translate } from '@/constants/translations';
import { localizeContent } from '@/services/contentLocalization';

test('lazy interface dictionaries preserve the stable English key contract', async () => {
  const [{ UK_TRANSLATIONS }, { RU_TRANSLATIONS }] = await Promise.all([
    import('@/constants/translations.uk'),
    import('@/constants/translations.ru'),
  ]);
  const englishKeys = Object.keys(EN_TRANSLATIONS).sort();
  assert.deepEqual(Object.keys(UK_TRANSLATIONS).sort(), englishKeys);
  assert.deepEqual(Object.keys(RU_TRANSLATIONS).sort(), englishKeys);
  const placeholders = (value) => [...value.matchAll(/\{[A-Za-z][A-Za-z0-9]*\}|%s|\{\{[^}]+\}\}/g)]
    .map((match) => match[0])
    .sort();
  for (const key of englishKeys) {
    assert.deepEqual(placeholders(UK_TRANSLATIONS[key]), placeholders(EN_TRANSLATIONS[key]), `UK placeholders: ${key}`);
    assert.deepEqual(placeholders(RU_TRANSLATIONS[key]), placeholders(EN_TRANSLATIONS[key]), `RU placeholders: ${key}`);
  }
  assert.equal(translate(UK_TRANSLATIONS, 'shell.forEmployee', { name: 'Olena' }), 'Для Olena');
  assert.equal(translate(RU_TRANSLATIONS, 'shell.forEmployee', { name: 'Alex' }), 'Для Alex');
});

test('localizes interface copy into natural Ukrainian and Russian', () => {
  assert.equal(localizeContent('uk', 'Peer recognition'), 'Визнання колег');
  assert.equal(localizeContent('ru', 'Peer recognition'), 'Признание коллег');
  const source = 'Disenchant requests from employees in this department will appear here. This frontend does not send payments.';
  assert.equal(localizeContent('uk', source), 'Тут з’являться запити на розпилення від працівників цього відділу. Цей інтерфейс не здійснює виплат.');
  assert.equal(localizeContent('ru', source), 'Здесь появятся запросы на распыление от сотрудников этого отдела. Этот интерфейс не выполняет выплаты.');
});

test('localizes the Achievements leaderboard controls and empty state', () => {
  assert.equal(localizeContent('uk', 'Your place in the team'), 'Ваше місце в команді');
  assert.equal(localizeContent('ru', 'See top 10'), 'Показать топ-10');
  assert.equal(localizeContent('uk', 'No leaderboard data'), 'Немає даних рейтингу');
  assert.match(
    localizeContent('ru', 'Leaderboard score: White ×1, Yellow ×10, Blue ×100. Radiant Sparks are excluded.'),
    /Radiant Sparks не учитываются/,
  );
});

test('uses correct plural forms for dynamic category counts', () => {
  assert.equal(localizeContent('uk', '1 active categories'), '1 активна категорія');
  assert.equal(localizeContent('uk', '3 active categories'), '3 активні категорії');
  assert.equal(localizeContent('uk', '10 active categories'), '10 активних категорій');
  assert.equal(localizeContent('ru', '1 active categories'), '1 активная категория');
  assert.equal(localizeContent('ru', '3 active categories'), '3 активные категории');
  assert.equal(localizeContent('ru', '10 active categories'), '10 активных категорий');
});

test('preserves interpolated business data and surrounding whitespace', () => {
  assert.equal(localizeContent('uk', '  Awarded by Olena  '), '  Автор нагороди: Olena  ');
  assert.equal(localizeContent('ru', 'Good morning, Alex.'), 'Доброе утро, Alex.');
  assert.equal(localizeContent('uk', 'Custom administrator text'), 'Custom administrator text');
});

test('preserves business meaning in critical transaction and approval copy', () => {
  assert.equal(localizeContent('uk', 'Disenchant request was not found.'), 'Запит на розпилення Sparks не знайдено.');
  assert.equal(localizeContent('ru', 'Transaction History'), 'История транзакций');
  assert.equal(localizeContent('uk', 'Sort leaderboard by Spark value'), 'Сортувати рейтинг за кількістю Sparks');
  assert.equal(localizeContent('ru', 'Approval pending'), 'Ожидает согласования');
  assert.equal(localizeContent('uk', 'Quality Gate cancelled.'), 'Обмеження якості скасовано.');
  assert.equal(localizeContent('ru', 'This Microsoft tenant is not allowed.'), 'Эта организация Microsoft не разрешена.');
});

test('localizes recently added server messages in both supported languages', () => {
  const source = 'Use your available quarterly nomination before gifting personal White Sparks.';
  assert.equal(
    localizeContent('uk', source),
    'Спочатку використайте доступну квартальну номінацію, а вже потім даруйте власні White Sparks.',
  );
  assert.equal(
    localizeContent('ru', source),
    'Сначала используйте доступную квартальную номинацию, а затем дарите личные White Sparks.',
  );
  assert.equal(
    localizeContent('uk', 'Inactive employee records cannot be edited.'),
    'Неактивні записи працівників не можна редагувати.',
  );
  assert.equal(
    localizeContent('ru', 'Inactive employee records cannot be edited.'),
    'Неактивные записи сотрудников нельзя редактировать.',
  );
});

test('localizes Task Board rules into natural Ukrainian and Russian', () => {
  assert.equal(
    localizeContent('uk', 'How Task Board assignments work'),
    'Як працюють завдання на Дошці оголошень',
  );
  assert.equal(
    localizeContent('ru', 'How Task Board assignments work'),
    'Как работают задания на Доске объявлений',
  );
  assert.match(
    localizeContent('uk', 'Completion and all configured reward credits are committed as one atomic operation. The reward can be credited only once.'),
    /атомарна операція/,
  );
  assert.match(
    localizeContent('ru', 'Changing the reward requires both approval confirmations again. A completed task reward can never be changed.'),
    /обоих этапов согласования/,
  );
});

test('localizes the revised Rules and pre-order copy without the retired GPM quota wording', () => {
  const employeeOfYear = 'Employee of the Year has one annual department award for each complete group of 10 active employees.';
  const gateDefault = 'New Quality Gates run from today through the end of the current quarter by default. A Head can change the dates before saving or cancel an active gate.';
  assert.match(localizeContent('uk', employeeOfYear), /повну групу з 10 активних працівників/);
  assert.match(localizeContent('ru', employeeOfYear), /полную группу из 10 активных сотрудников/);
  assert.match(localizeContent('uk', gateDefault), /до кінця поточного кварталу/);
  assert.match(localizeContent('ru', gateDefault), /до конца текущего квартала/);
  assert.equal(localizeContent('uk', 'Pre-order'), 'Передзамовлення');
  assert.equal(localizeContent('ru', 'Pre-order'), 'Предзаказ');
  assert.equal(localizeContent('uk', 'Available for pre-order'), 'Доступно для передзамовлення');
  assert.equal(localizeContent('ru', 'Confirm pre-order'), 'Подтвердите предзаказ');
});
