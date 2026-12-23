import { useState } from 'react';
import { Challenge, decodeChallenge } from '../records/challenge';

export function FriendScreen({ onBack, onRace }: { onBack: () => void; onRace: (c: Challenge) => void }) {
  const [code, setCode] = useState(''),
    [err, setErr] = useState('');
  return (
    <main className="sheet">
      <div className="sheet-in narrow">
        <header>
          <button className="ghost" onClick={onBack}>
            Back
          </button>
          <h1>Race a friend</h1>
        </header>
        <p className="lead">
          A race code holds a friend’s career track and the exact lap they drove on it. Paste one to chase their ghost.
        </p>
        <label>
          Race code
          <textarea
            id="race-code"
            rows={6}
            spellCheck={false}
            placeholder="LGP1.…"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setErr('');
            }}
          />
        </label>
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <div className="row">
          <button
            className="go big"
            onClick={() => {
              try {
                onRace(decodeChallenge(code));
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            Load their track
          </button>
        </div>
        <section>
          <h2>Send one</h2>
          <p>
            Finish a race on any track, then choose Copy race code on the results screen. Your friend races you on your
            career; have them send theirs back and race it for the away leg.
          </p>
        </section>
      </div>
    </main>
  );
}
