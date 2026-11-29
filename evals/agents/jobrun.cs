// jobrun: runs a command inside a Windows job object that ends every process in it when jobrun
// ends (task-2987). The memory eval starts each Umbra phase through it, so a process an agent
// detached with nohup or start, whose parent has already exited and which `taskkill /T` therefore
// cannot find, is still stopped when the runner kills the phase. Usage: jobrun <program> [args...]
// Build: csc.exe /nologo /out:jobrun.exe jobrun.cs

using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

static class JobRun
{
    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits { public long PerProcessUserTimeLimit; public long PerJobUserTimeLimit; public uint LimitFlags; public UIntPtr MinimumWorkingSetSize; public UIntPtr MaximumWorkingSetSize; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint PriorityClass; public uint SchedulingClass; }
    [StructLayout(LayoutKind.Sequential)]
    struct IoCounters { public ulong a, b, c, d, e, f; }
    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits { public BasicLimits Basic; public IoCounters Io; public UIntPtr ProcessMemoryLimit; public UIntPtr JobMemoryLimit; public UIntPtr PeakProcessMemoryUsed; public UIntPtr PeakJobMemoryUsed; }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref ExtendedLimits info, uint length);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();

    const uint KillOnJobClose = 0x2000;

    /// Quotes one argument the way the Windows C runtime reads it back.
    static string Quote(string arg)
    {
        if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return arg;
        var sb = new StringBuilder("\"");
        int slashes = 0;
        foreach (char ch in arg)
        {
            if (ch == '\\') { slashes++; continue; }
            if (ch == '"') { sb.Append('\\', slashes * 2 + 1); sb.Append('"'); slashes = 0; continue; }
            sb.Append('\\', slashes); slashes = 0; sb.Append(ch);
        }
        sb.Append('\\', slashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    static int Main(string[] args)
    {
        if (args.Length == 0) { Console.Error.WriteLine("usage: jobrun <program> [args...]"); return 2; }
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        var limits = new ExtendedLimits();
        limits.Basic.LimitFlags = KillOnJobClose;
        SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(ExtendedLimits)));
        AssignProcessToJobObject(job, GetCurrentProcess());
        var rest = new StringBuilder();
        for (int i = 1; i < args.Length; i++) { if (i > 1) rest.Append(' '); rest.Append(Quote(args[i])); }
        var info = new ProcessStartInfo(args[0], rest.ToString()) { UseShellExecute = false };
        using (var child = Process.Start(info))
        {
            child.WaitForExit();
            return child.ExitCode;
        }
    }
}
