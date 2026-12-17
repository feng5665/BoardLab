// SPDX-License-Identifier: MIT
using System;
using System.IO;
using System.Diagnostics;
using System.Windows.Forms;
[assembly: System.Reflection.AssemblyVersion("3.1.1.0")]
[assembly: System.Reflection.AssemblyTitle("BoardLab")]
[assembly: System.Reflection.AssemblyProduct("BoardLab")]
[assembly: System.Reflection.AssemblyDescription("BoardLab")]
internal static class Launcher
{
    [STAThread]
    static void Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        try
        {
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
                if (child.WaitForExit(1600) && child.ExitCode != 0)
                    throw new Exception(child.StandardError.ReadToEnd());
            }
        }
        catch (Exception e)
        {
            MessageBox.Show(e.Message,"BoardLab 启动失败",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        }
    }
}
