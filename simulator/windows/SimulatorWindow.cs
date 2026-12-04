using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("科目三模拟")]
[assembly: AssemblyVersion("1.0.9.0")]
[assembly: AssemblyFileVersion("1.0.9.0")]

namespace Ke3Simulator
{
    internal sealed class SimulatorWindow : Form
    {
        private const string LocalHost = "ke3-simulator.example";
        internal WebView2 Browser { get; private set; }

        internal SimulatorWindow(string profile)
        {
            Text = "科目三模拟";
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(1100, 860);
            MinimumSize = new Size(340, 500);
            BackColor = Color.FromArgb(16, 19, 23);
            Browser = new WebView2 {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = BackColor
            };
            Controls.Add(Browser);
            Shown += async (sender, args) =>
            {
                try
                {
                    var content = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
                    if (!File.Exists(Path.Combine(content, "index.html")) ||
                        !File.Exists(Path.Combine(content, "assets", "lesson.mp4")))
                        throw new IOException("程序文件不完整。请解压整个 ZIP 后再运行。");

                    var environment = await CoreWebView2Environment.CreateAsync(null, profile);
                    await Browser.EnsureCoreWebView2Async(environment);
                    if (IsDisposed) return;

                    var web = Browser.CoreWebView2;
                    web.SetVirtualHostNameToFolderMapping(LocalHost, content, CoreWebView2HostResourceAccessKind.Deny);
                    web.Settings.AreDevToolsEnabled = false;
                    web.Settings.AreDefaultContextMenusEnabled = false;
                    web.NavigationStarting += (view, navigation) =>
                    {
                        Uri uri;
                        navigation.Cancel = !Uri.TryCreate(navigation.Uri, UriKind.Absolute, out uri)
                            || uri.Scheme != Uri.UriSchemeHttps || uri.Host != LocalHost;
                    };
                    web.NewWindowRequested += (view, request) => request.Handled = true;
                    web.Navigate("https://" + LocalHost + "/index.html");
                }
                catch (WebView2RuntimeNotFoundException)
                {
                    if (IsDisposed) return;
                    MessageBox.Show(this, "请安装 Microsoft Edge WebView2 Runtime 后重新打开科目三模拟。",
                        "缺少 WebView2 运行时", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    Close();
                }
                catch (Exception error)
                {
                    if (IsDisposed) return;
                    MessageBox.Show(this, error.Message, "科目三模拟启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    Close();
                }
            };
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string profile = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Ke3Simulator", "WebView2");
            Application.Run(new SimulatorWindow(profile));
        }
    }
}
