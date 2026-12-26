# Voice interface

- **Objective** — Capture a short instruction and return an editable transcript and optional spoken reply.
- **User story** — An owner can speak in Hinglish or provide a prerecorded note.
- **Functional requirements** — Recording state, live levels, cancellation, upload, text editing, playback, and clear provider status.
- **Technical approach** — Use MediaRecorder, Web Audio levels, and server-side Saaras and Bulbul adapters.
- **Dependencies** — Microphone permission, secure browser context, and Sarvam credentials in live mode.
- **Acceptance criteria** — The bundled voice demo leads to the same confirmation flow as typed input.
- **Test scenarios** — Compare sample transcript flow, denied permission, recording cancel, and playback controls.
- **Implementation status** — See the verification evidence and open items in [TODO.md](../TODO.md) and [TESTING.md](../docs/TESTING.md).
