import { describe, expect, it } from 'vitest';
import {
  type EmbedAttributes,
  embedPage,
  embedReadme,
  embedSnippet,
  escapeInlineScript,
  sceneTag,
} from './embedHtml.ts';

const attributes: EmbedAttributes = {
  interaction: 'mouse',
  autoplay: true,
  transparent: false,
  alt: 'Chrome "logo" <3',
};

describe('embed HTML', () => {
  it('writes the element with escaped attributes', () => {
    expect(sceneTag('scene.galbe', attributes)).toBe(
      '<galbe-scene src="scene.galbe" interaction="mouse" autoplay alt="Chrome &quot;logo&quot; &lt;3"></galbe-scene>',
    );
    expect(
      sceneTag('a.galbe', { ...attributes, autoplay: false, transparent: true, alt: ' ' }),
    ).toBe('<galbe-scene src="a.galbe" interaction="mouse" transparent></galbe-scene>');
  });

  it('gives a two-line snippet', () => {
    const lines = embedSnippet(attributes).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('<script type="module" src="galbe-player.js"></script>');
  });

  it('keeps inline scripts from closing early', () => {
    expect(escapeInlineScript('a = "</script>"; b = "</SCRIPT"')).toBe(
      'a = "<\\/script>"; b = "<\\/SCRIPT"',
    );
    const page = embedPage({
      title: 'A <b> test',
      attributes,
      aspect: 9 / 16,
      background: '#000000',
      player: { source: 'const x = "</script>";' },
      scene: 'data:application/vnd.galbe+zip;base64,AAAA',
    });
    expect(page.match(/<\/script>/g)).toHaveLength(1);
    expect(page).toContain('<title>A &lt;b&gt; test</title>');
    expect(page).toContain('calc(100vh * 0.56250)');
    expect(page.indexOf('<galbe-scene')).toBeLessThan(page.indexOf('<script'));
  });

  it('links an external player in hosted pages', () => {
    const page = embedPage({
      title: 'x',
      attributes,
      aspect: 1,
      background: '#fff',
      player: { src: 'galbe-player.js' },
      scene: 'scene.galbe',
    });
    expect(page).toContain('<script type="module" src="galbe-player.js"></script>');
    expect(embedReadme('x', attributes)).toContain(embedSnippet(attributes));
  });
});
