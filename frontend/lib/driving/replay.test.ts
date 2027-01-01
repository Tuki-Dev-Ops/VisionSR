import assert from "node:assert/strict";
import test from "node:test";
import { selectDrive, useDrivingStore } from "../../store/drivingStore.ts";
import { replayRange, replayStep } from "./replay.ts";

test("dashcam playback includes the first and last frames", () => {
  assert.deepEqual(replayRange(97.2, "full", true), { start: 0, end: 97.2 });
  assert.equal(replayRange(97.2, "opening", true).start, 0);
});

test("thirds divide the playable recording without gaps", () => {
  assert.deepEqual(replayRange(100, "full"), { start: 5, end: 95 });
  assert.deepEqual(replayRange(100, "opening"), { start: 5, end: 35 });
  assert.deepEqual(replayRange(100, "middle"), { start: 35, end: 65 });
  assert.deepEqual(replayRange(100, "final"), { start: 65, end: 95 });
});

test("paused seeks clamp, playback loops inside the section", () => {
  const range = replayRange(100, "middle");
  assert.deepEqual(replayStep(range, 40, 0, 40.1), { time: 40.1, moved: true });
  assert.equal(replayStep(range, 40, 0, 80).time, 65);
  assert.equal(replayStep(range, 65, 0, null).time, 65);
  assert.deepEqual(replayStep(range, 65, 0.1, null), { time: 35, moved: true });
});

test("switching sections preserves the recording and pause, clearing manual input and pending seeks", () => {
  const { driveId } = useDrivingStore.getState();
  useDrivingStore.setState({ control: "manual", playing: false, following: false, steer: 1, seek: 80 });
  selectDrive(driveId, "middle");
  const state = useDrivingStore.getState();
  assert.equal(state.driveId, driveId);
  assert.equal(state.section, "middle");
  assert.equal(state.playing, false);
  assert.equal(state.control, "replay");
  assert.equal(state.following, true);
  assert.equal(state.steer, 0);
  assert.equal(state.seek, null);
  selectDrive("another");
  assert.equal(useDrivingStore.getState().section, "full");
});
