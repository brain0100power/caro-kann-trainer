import { useState } from 'react';
import { plural } from '../../components/format';
import type { Settings } from '../../settings/settings';
import { MAX_BACKUP_BYTES, additions, isEmpty, readBackup, writeBackup, type Backup, type BackupProblem, type UserData } from '../../storage/backup';

export interface BackupActions {
  /** Everything that is stored in this browser. */
  read: () => Promise<UserData>;
  /** Adds what is missing and starts the app again with it. */
  restore: (data: UserData, settings: Settings | null) => Promise<void>;
}

interface Props {
  settings: Settings;
  now: () => number;
  actions: BackupActions;
}

const PROBLEM: Record<BackupProblem | 'unreadable' | 'too-large' | 'not-saved' | 'not-restored', string> = {
  'other-file': 'This is not a backup of the Caro-Kann Trainer, or the file is damaged. Nothing was changed.',
  newer: 'This backup was made with a newer version of the app. Reload the app first. Nothing was changed.',
  unreadable: 'The file could not be read. Nothing was changed.',
  'too-large': 'This file is too large to be a backup. Nothing was changed.',
  'not-saved': 'The backup could not be made. Your progress in this browser is not affected.',
  'not-restored': 'The backup could not be stored in this browser. Nothing was changed.',
};

const describe = (d: UserData): string =>
  ([[d.attempts.length, 'repertoire answer'], [d.puzzleAttempts.length, 'Punish or own-game result'], [d.games.length, 'game']] as const)
    .filter(([n]) => n > 0).map(([n, one]) => plural(n, one)).join(', ') || 'no results or games';

export function BackupSettings({ settings, now, actions }: Props) {
  const [opened, setOpened] = useState<{ backup: Backup; added: UserData; withSettings: boolean } | null>(null);
  const [problem, setProblem] = useState<keyof typeof PROBLEM | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const at = now();
    const url = URL.createObjectURL(new Blob([writeBackup(await actions.read(), settings, at)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `caro-kann-trainer-${new Date(at).toISOString().slice(0, 10)}.json`;
    link.click();
    // The download has started by then.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    // Asks the browser not to delete the data when space runs low.
    await navigator.storage?.persist?.().catch(() => false);
  };
  const open = async (file: File) => {
    setOpened(null);
    setProblem(null);
    if (file.size > MAX_BACKUP_BYTES) return setProblem('too-large');
    const backup = readBackup(await file.text());
    if (typeof backup === 'string') return setProblem(backup);
    const here = await actions.read();
    setOpened({ backup, added: additions(here, backup), withSettings: isEmpty(here) && backup.settings !== null });
  };
  const run = (work: Promise<unknown>, failure: keyof typeof PROBLEM) => {
    setBusy(true);
    setProblem(null);
    work.catch((e: unknown) => {
      console.error('Backup', e);
      setProblem(failure);
    }).finally(() => setBusy(false));
  };

  const nothingNew = opened !== null && isEmpty(opened.added);
  return (
    <fieldset>
      <legend>Backup</legend>
      <p className="hint">Your progress is stored only in this browser and only for this web address. It is not copied to your other devices. A backup file protects it and moves it. It contains your results, settings and imported games, but not your Lichess sign-in or the downloaded statistics.</p>
      <div><button disabled={busy} onClick={() => run(save(), 'not-saved')}>Save a backup</button></div>
      <label className="field">Restore from a backup
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) run(open(file), 'unreadable');
          }}
        />
      </label>
      <div role="status" data-testid="backup">
        {problem && <p className="note bad">{PROBLEM[problem]}</p>}
        {opened && (
          <div className="note">
            <p>Backup of {new Date(opened.backup.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}: {describe(opened.backup)}.{opened.backup.unreadable > 0 && ` ${plural(opened.backup.unreadable, 'damaged entry', 'damaged entries')} will be left out.`}{opened.backup.uncheckedGames > 0 && ` ${plural(opened.backup.uncheckedGames, 'game')} will have to be checked for mistakes again.`}</p>
            <p>{isEmpty(opened.backup) ? 'There is nothing to add.' : nothingNew ? 'All of it is already in this browser.' : <><strong>New here:</strong> {describe(opened.added)}. What is already in this browser stays.</>}</p>
            {opened.backup.settings && (
              <label className="check">
                <input type="checkbox" checked={opened.withSettings} onChange={(e) => setOpened({ ...opened, withSettings: e.target.checked })} />
                Replace my settings with those from the backup
              </label>
            )}
            <div className="controls start">
              <button className="primary" disabled={busy || (nothingNew && !opened.withSettings)} onClick={() => run(actions.restore(opened.backup, opened.withSettings ? opened.backup.settings : null), 'not-restored')}>Restore</button>
              <button disabled={busy} onClick={() => setOpened(null)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </fieldset>
  );
}
