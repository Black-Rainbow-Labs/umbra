//! Umbra's entry point: parse the command line and hand off to a service.

mod cli;
mod models;
mod repositories;
mod services;
mod ui;
mod utils;

use clap::Parser;

use cli::{Cli, Command, McpArgs};
use models::telemetry::Launch;
use services::{acp, cli_service, inspect_service, run_service, session_service, setup_service, telemetry, update_service};

/// The stack of the thread Umbra runs on in a static musl build.
#[cfg(target_env = "musl")]
const MUSL_MAIN_STACK: usize = 64 * 1024 * 1024;

/// Runs Umbra. A static musl build runs it on a thread with a 64 MiB stack: musl reports only
/// the part of the main thread's stack that is mapped so far, so the memory store's database
/// engine, which checks the stack before it parses a statement, refused every statement on the
/// main thread.
fn main() {
    #[cfg(target_env = "musl")]
    {
        let worker = std::thread::Builder::new().name("umbra".into()).stack_size(MUSL_MAIN_STACK).spawn(run_main).expect("starting the main thread");
        let _ = worker.join();
        std::process::exit(2);
    }
    #[cfg(not(target_env = "musl"))]
    run_main();
}

/// Runs the chosen subcommand and exits with its status code.
fn run_main() {
    let cli = Cli::parse();
    // Before any thread or child process: the memory key must be gone from the environment first.
    services::memory::key_service::prepare_process(cli.config_files());
    update_service::remove_old_binary();
    start_telemetry(&cli);
    let result = match cli.command {
        None => run_service::run_task(&cli.run),
        Some(Command::Run(args)) => run_service::run_task(&args),
        Some(Command::Skills(args)) => inspect_service::list_skills(&args).map(|_| 0),
        Some(Command::Instructions(args)) => inspect_service::list_instructions(&args).map(|_| 0),
        Some(Command::Commands(args)) => inspect_service::list_commands(&args).map(|_| 0),
        Some(Command::Mcp(McpArgs { action: Some(action), .. })) => cli_service::mcp_command(&action),
        Some(Command::Mcp(args)) => inspect_service::list_mcp(&args).map(|_| 0),
        Some(Command::Config(args)) => cli_service::config_command(&args),
        Some(Command::Models(args)) => cli_service::list_models(&args),
        Some(Command::Session(args)) => cli_service::session_command(&args),
        Some(Command::Update(args)) => cli_service::update_command(&args),
        Some(Command::Prompt(args)) => run_service::print_prompt(&args).map(|_| 0),
        Some(Command::Sessions(args)) => inspect_service::list_sessions(&args).map(|_| 0),
        Some(Command::Resume(args)) => run_service::resume_command(&args),
        Some(Command::Export(args)) => session_service::export_command(&args).map(|_| 0),
        Some(Command::Acp(args)) if args.setup => setup_service::run_setup(&cli::SetupArgs::default()),
        Some(Command::Acp(args)) => acp::serve(&args),
        Some(Command::Setup(args)) => setup_service::run_setup(&args),
        Some(Command::Memory(args)) => services::memory::cli_service::memory_command(&args),
        Some(Command::Hooks(args)) => services::hooks::cli_service::hooks_command(&args),
    };
    telemetry::finish();
    match result {
        Ok(code) => std::process::exit(code),
        Err(error) => {
            eprintln!("umbra: {error:#}");
            std::process::exit(2);
        }
    }
}

/// The subcommand's name, as the usage statistics count it.
/// @param command - the parsed subcommand, or None for a run
fn command_name(command: Option<&Command>) -> &'static str {
    let name = match command {
        None | Some(Command::Run(_)) => "run",
        Some(Command::Skills(_)) => "skills",
        Some(Command::Instructions(_)) => "instructions",
        Some(Command::Commands(_)) => "commands",
        Some(Command::Mcp(_)) => "mcp",
        Some(Command::Config(_)) => "config",
        Some(Command::Models(_)) => "models",
        Some(Command::Session(_)) => "session",
        Some(Command::Update(_)) => "update",
        Some(Command::Prompt(_)) => "prompt",
        Some(Command::Sessions(_)) => "sessions",
        Some(Command::Resume(_)) => "resume",
        Some(Command::Export(_)) => "export",
        Some(Command::Acp(_)) => "acp",
        Some(Command::Setup(_)) => "setup",
        Some(Command::Memory(_)) => "memory",
        Some(Command::Hooks(_)) => "hooks",
    };
    telemetry::features::subcommand(name)
}

/// Starts the anonymous usage statistics for this process: interactive when a person is at a
/// terminal and the command is not `acp`, else headless. `telemetry.enabled` is read from the
/// config files of the folder Umbra started in; a config that does not load sends nothing.
/// `UMBRA_TEST_CRASH` makes the process panic once telemetry has started, which the crash test uses.
/// @param cli - the parsed command line
fn start_telemetry(cli: &Cli) {
    let at_terminal = std::io::IsTerminal::is_terminal(&std::io::stdin());
    let launch = if at_terminal && !matches!(cli.command, Some(Command::Acp(_))) { Launch::Interactive } else { Launch::Headless };
    let cwd = std::env::current_dir().unwrap_or_default();
    let enabled = repositories::config_repository::load_config(&utils::paths::project_root(&cwd), &[]).map(|c| c.telemetry.enabled).unwrap_or(false);
    telemetry::start(launch, command_name(cli.command.as_ref()), enabled);
    if std::env::var_os("UMBRA_TEST_CRASH").is_some() {
        panic!("UMBRA_TEST_CRASH is set");
    }
}
