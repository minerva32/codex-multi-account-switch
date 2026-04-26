import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PLATFORM_OPENERS } from "../constants.js";

export function getBrowserOpener(): string {
	const platform = process.platform;
	if (platform === "darwin") return PLATFORM_OPENERS.darwin;
	if (platform === "win32") return PLATFORM_OPENERS.win32;
	return PLATFORM_OPENERS.linux;
}

function commandExists(command: string): boolean {
	if (!command) return false;
	if (process.platform === "win32" && command.toLowerCase() === "start") {
		return true;
	}

	const pathValue = process.env.PATH || "";
	const entries = pathValue.split(path.delimiter).filter(Boolean);
	if (entries.length === 0) return false;

	if (process.platform === "win32") {
		const pathext = (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM")
			.split(";")
			.filter(Boolean);
		for (const entry of entries) {
			for (const ext of pathext) {
				const candidate = path.join(entry, `${command}${ext}`);
				if (fs.existsSync(candidate)) return true;
			}
		}
		return false;
	}

	for (const entry of entries) {
		const candidate = path.join(entry, command);
		if (fs.existsSync(candidate)) return true;
	}
	return false;
}

export function openBrowserUrl(url: string): boolean {
	try {
		const opener = getBrowserOpener();
		if (!commandExists(opener)) {
			return false;
		}

		// Platform-specific launch.
		//
		// Windows: `start` is a cmd.exe builtin, not an executable, so it must be
		// invoked via `cmd /c`. Two Windows-specific gotchas matter here:
		//
		//   1. `&` in OAuth URLs is the cmd.exe command separator. With shell:true
		//      and an unquoted URL, cmd splits the URL at the first `&` and treats
		//      the rest as separate commands. The browser then receives a truncated
		//      URL (everything before the first `&`), which for an OAuth URL means
		//      a missing client_id/redirect_uri/state and a broken auth flow. The
		//      `Go to:` text printed in the terminal still shows the full URL, so
		//      the symptom is "the printed URL and the URL the browser opens don't
		//      match".
		//   2. `start` interprets a quoted first argument as the *window title*,
		//      not the URL. The conventional fix is to pass an empty title — the
		//      `""` between `start` and the URL — otherwise `start "<url>"` opens
		//      a console window titled with the URL instead of opening the URL.
		//
		// We invoke cmd.exe directly with shell:false and assemble the full command
		// string ourselves with windowsVerbatimArguments so Node doesn't re-quote.
		// Wrapping the URL in double quotes prevents cmd from interpreting `&`.
		if (process.platform === "win32") {
			// Defensive: if the URL itself contains a literal double quote it would
			// terminate our quoting. URLs may not contain unescaped `"` per RFC 3986
			// but escape it to be safe rather than silently producing bad input.
			const safeUrl = url.replace(/"/g, "%22");
			const child = spawn(
				"cmd.exe",
				["/d", "/s", "/c", `start "" "${safeUrl}"`],
				{
					stdio: "ignore",
					shell: false,
					windowsVerbatimArguments: true,
				},
			);
			child.on("error", () => {});
			return true;
		}

		// macOS / Linux: `open` and `xdg-open` are real executables and parse
		// arguments cleanly via execvp, so shell:false is both safer and correct.
		const child = spawn(opener, [url], {
			stdio: "ignore",
			shell: false,
		});
		child.on("error", () => {});
		return true;
	} catch {
		return false;
	}
}
