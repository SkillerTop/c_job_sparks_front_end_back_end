import assert from 'node:assert/strict';
import test from 'node:test';
import { localizeNotification } from '../src/notification-localization.js';

test('localizes notification literals and preserves English', () => {
  assert.equal(localizeNotification('uk', 'Purchase completed'), 'Покупку завершено');
  assert.equal(localizeNotification('ru', 'Purchase completed'), 'Покупка завершена');
  assert.equal(localizeNotification('uk', 'Pre-order placed'), 'Передзамовлення оформлено');
  assert.equal(localizeNotification('en', 'Purchase completed'), 'Purchase completed');
});

test('localizes dynamic notification content without changing business values', () => {
  assert.equal(
    localizeNotification('uk', 'Your purchase of Monitor Pro is complete.'),
    'Покупку «Monitor Pro» завершено.',
  );
  assert.equal(
    localizeNotification('ru', 'Q3 2026 performance was imported with 3 White Sparks.'),
    'Результаты за Q3 2026 импортированы; начислено 3 White Sparks.',
  );
  assert.equal(
    localizeNotification('ru', 'Your pre-order of Monitor Pro was placed and sent for fulfillment.'),
    'Предзаказ «Monitor Pro» оформлен и передан на выполнение.',
  );
  assert.equal(
    localizeNotification('uk', 'person@c-job.com requested access with Microsoft.'),
    'person@c-job.com запитує доступ через Microsoft.',
  );
});

test('keeps administrator-entered reasons unchanged', () => {
  const reason = 'Approved after a manual HR check';
  assert.equal(localizeNotification('uk', reason), reason);
  assert.equal(localizeNotification('ru', reason), reason);
});

test('localizes Task Board booking, completion and reward values', () => {
  assert.equal(localizeNotification('uk', 'New Task Board assignment'), 'Нове завдання на Дошці оголошень');
  assert.equal(
    localizeNotification('ru', 'The task “Prepare training” was published with a reward of 7 White + 2 Yellow Sparks.'),
    'Опубликовано задание «Prepare training» с наградой 7 White + 2 Yellow Sparks.',
  );
  assert.equal(localizeNotification('ru', 'Task completed'), 'Задание выполнено');
  assert.equal(
    localizeNotification('ru', 'The task “Prepare training” was marked as completed. You received 7 White + 2 Yellow + 1 Blue Sparks.'),
    'Задание «Prepare training» отмечено как выполненное. Вам начислено 7 White + 2 Yellow + 1 Blue Sparks.',
  );
  assert.equal(
    localizeNotification('uk', 'Alex Stone booked the task “Prepare training”.'),
    'Alex Stone забронював(-ла) завдання «Prepare training».',
  );
  assert.equal(
    localizeNotification('ru', 'Alex Stone from Engineering booked the task “Prepare training”.'),
    'Alex Stone из отдела «Engineering» забронировал(а) задание «Prepare training».',
  );
});
