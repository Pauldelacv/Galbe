import { PostStack } from '@galbe/engine';
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { drawWithEffects } from '../engine/cleanRender.ts';
import {
  effectRuntime,
  markEffectChange,
  resetEffectInteraction,
} from '../engine/effectRuntime.ts';
import { useEvaluatedStore } from '../engine/evaluatedStore.ts';
import { setViewportRefresh, showFrame } from '../engine/frame.ts';
import { controller, publishStatus, setInvalidate, viewport } from '../engine/studioEngine.ts';
import { useDocumentStore } from '../state/documentStore.ts';
import { usePlaybackStore } from '../state/playbackStore.ts';
import { usePreviewStore } from '../state/previewStore.ts';
import { useUiStore } from '../state/uiStore.ts';

/** Keeps the engine in sync with the document and wires it into the R3F scene. */
export function SceneBridge() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    setInvalidate(invalidate);
    viewport.gl = gl;
    viewport.scene = scene;
    viewport.camera = camera;
    const post = new PostStack(gl, controller.background);
    viewport.post = post;
    controller.attach(scene, { content: false });

    const apply = () => {
      const { time } = usePlaybackStore.getState();
      // A hover preview shows the document as it would be after clicking.
      const source = usePreviewStore.getState().doc ?? useDocumentStore.getState().doc;
      const { doc } = showFrame(source, time, { live: true });
      useEvaluatedStore.setState({ doc, time });
      markEffectChange();
      publishStatus();
      invalidate();
    };
    apply();
    setViewportRefresh(apply);
    const unsubscribe = useDocumentStore.subscribe((state, previous) => {
      if (state.doc !== previous.doc) apply();
    });
    const unsubscribePreview = usePreviewStore.subscribe((state, previous) => {
      if (state.doc !== previous.doc) apply();
    });
    const unsubscribeUi = useUiStore.subscribe((state, previous) => {
      if (state.interact === previous.interact) return;
      resetEffectInteraction();
      apply();
    });
    const unsubscribePlayback = usePlaybackStore.subscribe((state, previous) => {
      if (state.playing !== previous.playing) controller.setPlaying(state.playing);
      if (state.time !== previous.time || state.playing !== previous.playing) apply();
    });
    return () => {
      unsubscribe();
      unsubscribePreview();
      unsubscribeUi();
      unsubscribePlayback();
      setViewportRefresh(() => {});
      controller.setPlaying(false);
      controller.detach();
      post.dispose();
      viewport.post = null;
      viewport.gl = viewport.scene = viewport.camera = null;
      setInvalidate(() => {});
    };
  }, [gl, scene, camera, invalidate]);

  // Pre-passes (contact shadows), then the frame itself, through the effect stack if any.
  // A positive priority tells R3F that this hook renders the frame.
  useFrame((state, delta) => {
    const { gl: renderer, scene: frameScene, camera: frameCamera } = state;
    if (viewport.exporting) return;
    const now = performance.now();
    const dt = Math.min(Math.max(delta, 0), 0.1);
    let again = false;
    // Motion preset previews play from the playhead while hovered.
    const preview = usePreviewStore.getState();
    const playback = usePlaybackStore.getState();
    if (preview.doc && preview.animate && !playback.playing) {
      const { duration } = preview.doc.animation;
      const t = (playback.time + (now - preview.startedAt) / 1000) % Math.max(duration, 1e-3);
      showFrame(preview.doc, t, { live: true });
      again = true;
    }
    // Interact mode: pointer / drag effects follow their springs.
    if (useUiStore.getState().interact) {
      const effects = useEvaluatedStore.getState().doc?.effects ?? [];
      const step = effectRuntime.interaction.step(effects, dt);
      effectRuntime.centers.clear();
      for (const [id, centre] of step.centers) effectRuntime.centers.set(id, centre);
      if (step.active) {
        again = true;
        markEffectChange();
      }
    }
    // Trails advance in real time and keep drawing until they have faded out.
    const post = viewport.post;
    if (post?.active && post.hasFeedback) {
      post.stepFeedback(dt);
      const settle = (post.feedbackSettle + 0.2) * 1000;
      if (usePlaybackStore.getState().playing || now - effectRuntime.changedAt < settle)
        again = true;
    }
    controller.prepareFrame(renderer);
    drawWithEffects(renderer, frameScene, frameCamera);
    if (again) state.invalidate();
  }, 1);

  const onClick = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 4) return;
    event.stopPropagation();
    const id = controller.nodeIdOf(event.object);
    if (!id) return;
    const node = useDocumentStore.getState().doc.nodes.find((candidate) => candidate.id === id);
    if (!node || node.locked) return;
    useUiStore.getState().select([id], event.shiftKey ? 'toggle' : 'replace');
    // Alt+click on a shape picks the clicked path (its material is then edited).
    const pathId = event.object.userData.pathId;
    if (event.altKey && node.type === 'shape' && typeof pathId === 'string') {
      useUiStore.getState().setActivePath(pathId);
    }
  };

  const onDoubleClick = (event: ThreeEvent<MouseEvent>) => {
    const id = controller.nodeIdOf(event.object);
    const node = useDocumentStore.getState().doc.nodes.find((candidate) => candidate.id === id);
    if (node?.type === 'text' && !node.locked) {
      event.stopPropagation();
      useUiStore.getState().select([node.id]);
      useUiStore.getState().requestTextFocus();
    }
  };

  return <primitive object={controller.content} onClick={onClick} onDoubleClick={onDoubleClick} />;
}
