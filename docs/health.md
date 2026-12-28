# Is everything running?

<HealthCheck />

## How to repair it

1. Press **Repair** above. It opens GitHub; log in as the owner of the repository.
2. Press **Run workflow**. The text may stay empty.
3. Press the green **Run workflow** button. After two minutes the run is green or red, and its page says what was wrong and what was done.

The button starts the clock, the orchestrator and the search for stuck work again, cancels runs that hang, and checks that the orchestrator decides again. When GitHub allows no more requests, it waits until the next hour begins; nothing else has to be done.

**An agent looks for the cause** when that did not help, or when you write into the text what is wrong. It gets a ticket with everything the button found, and its repair is tested and merged like any other change.

**What the button cannot repair:** an expired plan token, a reached limit of the plan (work continues by itself when it is renewed), and an outage of [GitHub](https://www.githubstatus.com).
