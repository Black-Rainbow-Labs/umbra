//! What the agent loop tells a front end while it works. The terminal prints the run itself and
//! uses the hook that does nothing; the ACP server uses one that sends session updates to the
//! editor and asks the editor before a command runs.

use super::interaction_service::Decision;
use crate::models::action::{Action, Observation};
use crate::models::model_response::ReplyDelta;

/// The events of a run, each called on the thread that runs the agent. Every method has a default
/// that does nothing, so a front end only writes the ones it needs.
pub trait AgentEvents {
    /// A model call for the next step is about to start. Not called for a compaction summary.
    fn reply_started(&mut self) {}

    /// A piece of the reply arrived. The whole text still comes with `reply`.
    /// @param _delta - a piece of text or thinking, or the news that the request is sent again
    fn reply_delta(&mut self, _delta: &ReplyDelta) {}

    /// One action of the reply is written completely, while the model may go on writing. It has not been
    /// checked by a hook or allowed by anybody, and it does not run before the reply is complete. The same
    /// action comes again with `reply`. Not called for a provider that does not stream its tool calls.
    /// @param _action - the action
    fn action_written(&mut self, _action: &Action) {}

    /// The reply is not used, after its pieces were sent: the model is asked again. A reply that
    /// could not be read is told with `notice` instead.
    /// @param _reason - why it is not used
    fn reply_dropped(&mut self, _reason: &str) {}

    /// The model replied. Called once per model call that produced usable actions.
    /// @param _content - the reply text
    /// @param _actions - the actions it asked for, in order
    fn reply(&mut self, _content: &str, _actions: &[Action]) {}

    /// An action is about to run.
    /// @param _index - its position in the reply's actions
    /// @param _action - the action
    fn action_started(&mut self, _index: usize, _action: &Action) {}

    /// An action finished.
    /// @param _index - its position in the reply's actions
    /// @param _action - the action
    /// @param _observation - what it returned
    fn action_finished(&mut self, _index: usize, _action: &Action, _observation: &Observation) {}

    /// An action was not run: it was refused, the turn was cancelled, or an earlier action ended
    /// the run.
    /// @param _index - its position in the reply's actions
    /// @param _action - the action
    /// @param _reason - what the model is told
    fn action_not_run(&mut self, _index: usize, _action: &Action, _reason: &str) {}

    /// A notice the terminal shows under a heading, such as a compaction or a format error.
    /// @param _label - the heading
    /// @param _text - the notice
    fn notice(&mut self, _label: &str, _text: &str) {}

    /// The numbers after a model call.
    /// @param _used - the estimated size of the next request in tokens
    /// @param _window - the model's context window in tokens
    /// @param _cost - the session's cost so far in dollars
    fn usage(&mut self, _used: u64, _window: u64, _cost: f64) {}

    /// Decides whether actions run. None hands the decision to the terminal's confirm prompt.
    /// @param _actions - the actions the model asked for
    fn confirm(&mut self, _actions: &[Action]) -> Option<Decision> {
        None
    }

    /// A sub agent started for a `task` call.
    /// @param _number - the session's count of sub agents, 1 for the first
    /// @param _agent - `explore` or `general`
    /// @param _prompt - the first line of its prompt
    fn child_started(&mut self, _number: u32, _agent: &str, _prompt: &str) {}

    /// A sub agent's action started (no observation yet) or finished (with its observation).
    /// @param _number - the sub agent's number
    /// @param _agent - `explore` or `general`
    /// @param _index - its position in the sub agent's reply
    /// @param _action - the action
    /// @param _observation - its result, once it finished
    fn child_action(&mut self, _number: u32, _agent: &str, _index: usize, _action: &Action, _observation: Option<&Observation>) {}

    /// A sub agent ended.
    /// @param _number - the sub agent's number
    /// @param _agent - `explore` or `general`
    /// @param _status - how it ended, such as `done` or `step limit`
    /// @param _commands - how many commands it ran
    /// @param _seconds - how long it ran
    fn child_finished(&mut self, _number: u32, _agent: &str, _status: &str, _commands: usize, _seconds: f64) {}

    /// True when this front end draws sub agents itself, so the terminal does not print their start
    /// and end lines.
    fn draws_children(&self) -> bool {
        false
    }
}

/// The hook the terminal uses: it does nothing, because the terminal prints the run itself.
pub struct NoEvents;

impl AgentEvents for NoEvents {}
