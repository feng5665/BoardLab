// SPDX-License-Identifier: MIT
using System;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
[assembly: System.Reflection.AssemblyVersion("3.2.0.0")]
[assembly: System.Reflection.AssemblyTitle("BoardLab")]
[assembly: System.Reflection.AssemblyProduct("BoardLab")]
[assembly: System.Reflection.AssemblyDescription("BoardLab")]
public sealed class BoardLabPicker : IWin32Window
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    delegate bool WindowCallback(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int count);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr hwnd, StringBuilder text, int count);

    public IntPtr Handle { get; private set; }

    static bool IsBoardLab(IntPtr hwnd)
    {
        var text = new StringBuilder(128);
        GetClassName(hwnd, text, text.Capacity);
        if (text.ToString() != "Chrome_WidgetWin_1") return false;
        GetWindowText(hwnd, text, text.Capacity);
        string title = text.ToString();
        return title == "BoardLab" || title.StartsWith("BoardLab · ", StringComparison.Ordinal)
            || title.StartsWith("BoardLab - ", StringComparison.Ordinal);
    }

    static BoardLabPicker ActiveOwner()
    {
        IntPtr active = GetForegroundWindow();
        if (IsBoardLab(active)) return new BoardLabPicker { Handle = active };

        // Focus can change while the helper starts. Only use an unambiguous app window.
        BoardLabPicker owner = null;
        EnumWindows(delegate(IntPtr hwnd, IntPtr unused) {
            if (!IsWindowVisible(hwnd) || IsIconic(hwnd) || !IsBoardLab(hwnd)) return true;
            if (owner != null) { owner = null; return false; }
            owner = new BoardLabPicker { Handle = hwnd };
            return true;
        }, IntPtr.Zero);
        return owner;
    }

    public static string Pick(string mode)
    {
        // Also covers simultaneous requests from different local servers.
        bool first;
        using (var gate = new System.Threading.Mutex(false, @"Local\BoardLab.FilePicker", out first))
        {
            if (!first) return null;
            Application.EnableVisualStyles();
            var owner = ActiveOwner();
            if (mode == "folder")
            {
                using (var picker = new FolderBrowserDialog { Description = "打开工程文件夹", ShowNewFolderButton = false })
                    return picker.ShowDialog(owner) == DialogResult.OK ? picker.SelectedPath : null;
            }
            using (var picker = new OpenFileDialog())
            {
                picker.Title = mode == "pcb" ? "导入 PCB" : "打开工程";
                picker.Filter = mode == "pcb"
                    ? "PCB / Gerber|*.epcb2;*.gko;*.gtl;*.gbl;*.gm1;*.gbr;*.zip"
                    : "EasyEDA Pro / ZIP / Gerber|*.eprj3;*.zip;*.epcb2;*.gko;*.gtl";
                return picker.ShowDialog(owner) == DialogResult.OK ? picker.FileName : null;
            }
        }
    }
}

internal static class Launcher
{
    [STAThread]
    static void Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        try
        {
            if (args.Length == 2 && args[0] == "--pick")
            {
                var file = BoardLabPicker.Pick(args[1]);
                if (file != null) Console.Write(Convert.ToBase64String(Encoding.UTF8.GetBytes(file)));
                return;
            }
            string runtime = Path.Combine(dir,"node.exe");
            if (!File.Exists(runtime) || !File.Exists(Path.Combine(dir,"server.mjs")))
                throw new FileNotFoundException("请解压完整的 BoardLab 文件夹再启动。");
            var info = new ProcessStartInfo(runtime,args.Length==1 && args[0]=="--serve" ? "server.mjs --serve" : "server.mjs");
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WorkingDirectory = dir;
            info.RedirectStandardError = true;
            using (var child = Process.Start(info))
            {
                if (child.WaitForExit(3000) && child.ExitCode != 0)
                    throw new Exception(child.StandardError.ReadToEnd());
            }
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message,"BoardLab 启动失败",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        }
    }
}
