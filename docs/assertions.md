# Assertions

V1 evaluates status, URL, title, visibility, existence, text, console errors, failed requests, response time, list counts, and JSON-path equality. Results contain expected and actual values rather than one opaque pass/fail flag.

UI assertions require browser execution. Data assertions work with both engines. All assertions are evaluated when execution reaches the QA stage so one run can explain multiple regressions.
