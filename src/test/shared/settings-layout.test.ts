import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_SETTINGS_PREVIEW_PX,
  MAX_SETTINGS_PREVIEW_PX,
  MIN_SETTINGS_PREVIEW_PX,
  clampSettingsPreviewPx,
  preferredSettingsPreviewPxForRanking,
} from '../../shared/settings-layout';

test('プレビュー幅の初期値と範囲', () => {
  assert.equal(clampSettingsPreviewPx(undefined), DEFAULT_SETTINGS_PREVIEW_PX);
  assert.equal(clampSettingsPreviewPx(380), 380);
  assert.equal(clampSettingsPreviewPx(10), MIN_SETTINGS_PREVIEW_PX);
  assert.equal(clampSettingsPreviewPx(9000), MAX_SETTINGS_PREVIEW_PX);
  assert.equal(MAX_SETTINGS_PREVIEW_PX, 1000);
});

test('両方（横）のときプレビュー希望幅は表2つ分', () => {
  assert.equal(preferredSettingsPreviewPxForRanking('likes', 420), null);
  assert.equal(preferredSettingsPreviewPxForRanking('both-vertical', 420), null);
  assert.equal(preferredSettingsPreviewPxForRanking('both-horizontal', 420), 420 * 2 + 12 + 48);
  assert.equal(preferredSettingsPreviewPxForRanking('both-horizontal', 10), 240 * 2 + 12 + 48);
});

test('ウィンドウが狭いときは設定側の幅を残す', () => {
  assert.equal(clampSettingsPreviewPx(500, 600), 320);
  assert.equal(clampSettingsPreviewPx(240, 600), 240);
});

test('横並びに足りない幅では保存したいプレビュー幅を維持する', () => {
  assert.equal(clampSettingsPreviewPx(380, 440), 380);
  assert.equal(clampSettingsPreviewPx(500, 400), 500);
  assert.equal(clampSettingsPreviewPx(180, 400), MIN_SETTINGS_PREVIEW_PX);
});
