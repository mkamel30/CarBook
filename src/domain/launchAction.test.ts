import { afterEach, describe, expect, it, vi } from 'vitest';
import { consumeLaunchAction, readLaunchAction } from './launchAction';

describe('readLaunchAction', () => {
  it('recognises the widget quick-add', () => {
    expect(readLaunchAction('?action=add-fuel')).toBe('add_fuel');
    expect(readLaunchAction('action=add-fuel')).toBe('add_fuel');
  });

  it('finds it among other parameters', () => {
    expect(readLaunchAction('?auth_code=abc&action=add-fuel')).toBe('add_fuel');
    expect(readLaunchAction('?action=add-fuel&x=1')).toBe('add_fuel');
  });

  it('accepts an encoded value', () => {
    expect(readLaunchAction('?action=add%2Dfuel')).toBe('add_fuel');
  });

  it('treats anything else as no action', () => {
    expect(readLaunchAction('')).toBeNull();
    expect(readLaunchAction(null)).toBeNull();
    expect(readLaunchAction(undefined)).toBeNull();
    expect(readLaunchAction('?action=')).toBeNull();
    expect(readLaunchAction('?action=delete-everything')).toBeNull();
    expect(readLaunchAction('?other=add-fuel')).toBeNull();
    // A value that cannot be decoded is not a valid action either.
    expect(readLaunchAction('?action=%E0%FF')).toBeNull();
  });

  it('matches the parameter name exactly, not as a substring', () => {
    expect(readLaunchAction('?subaction=add-fuel')).toBeNull();
  });
});

describe('consumeLaunchAction', () => {
  const restore: Array<() => void> = [];

  afterEach(() => {
    while (restore.length) restore.pop()!();
    vi.restoreAllMocks();
  });

  function stubBrowser(search: string) {
    const href = `https://localhost/${search}`;
    const replaceState = vi.fn();
    const window = { location: { href, search } } as unknown as Window & typeof globalThis;
    const history = { state: null, replaceState } as unknown as History;
    restore.push(
      () => {
        delete (globalThis as Record<string, unknown>).window;
        delete (globalThis as Record<string, unknown>).history;
      },
    );
    (globalThis as Record<string, unknown>).window = window;
    (globalThis as Record<string, unknown>).history = history;
    return replaceState;
  }

  it('is null outside a browser', () => {
    expect(consumeLaunchAction()).toBeNull();
  });

  it('strips the parameter so a reload cannot reopen the modal', () => {
    const replaceState = stubBrowser('?auth_code=abc&action=add-fuel');
    expect(consumeLaunchAction()).toBe('add_fuel');
    expect(replaceState).toHaveBeenCalledTimes(1);
    const written = replaceState.mock.calls[0][2];
    expect(written).not.toContain('action');
    expect(written).toContain('auth_code=abc');
  });

  it('touches nothing when there is no action', () => {
    const replaceState = stubBrowser('?theme=terminal');
    expect(consumeLaunchAction()).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
});
