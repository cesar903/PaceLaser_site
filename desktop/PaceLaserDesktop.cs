using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

internal static class PaceLaserDesktop
{
    [STAThread]
    private static int Main(string[] args)
    {
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        if (args.Length == 1 && args[0] == "--check")
        {
            try
            {
                CheckFiles(folder);
                using (Process node = Process.Start(NodeProcess(folder, "--version")))
                {
                    if (!node.WaitForExit(60000)) { node.Kill(); return 3; }
                    string version = node.StandardOutput.ReadToEnd().Trim();
                    int major;
                    return node.ExitCode == 0 && int.TryParse(version.TrimStart('v').Split('.')[0], out major) && major >= 22 ? 0 : 2;
                }
            }
            catch { return 1; }
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Launcher(folder));
        return 0;
    }

    private static void CheckFiles(string folder)
    {
        if (!File.Exists(Path.Combine(folder, "server.cjs")))
            throw new InvalidOperationException("Coloque o executável na pasta PaceLaser, ao lado de server.cjs.");
        if (!File.Exists(Path.Combine(folder, ".env")))
            throw new InvalidOperationException("O arquivo .env não está configurado. Abra a configuração para preenchê-lo.");
    }

    private static ProcessStartInfo NodeProcess(string folder, string arguments)
    {
        string node = Path.Combine(folder, "node.exe");
        if (!File.Exists(node))
            node = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
        if (!File.Exists(node)) node = "node.exe";

        return new ProcessStartInfo(node, arguments)
        {
            WorkingDirectory = folder,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true,
            RedirectStandardOutput = true
        };
    }

    private sealed class Launcher : Form
    {
        private readonly string folder;
        private readonly Label status;
        private readonly Button start;
        private readonly Button open;
        private readonly StringBuilder errors = new StringBuilder();
        private Process server;
        private string address;
        private bool starting;
        private bool closing;

        public Launcher(string folder)
        {
            this.folder = folder;
            Text = "PaceLaser Desktop";
            ClientSize = new Size(490, 220);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            Font = new Font("Segoe UI", 10);
            BackColor = Color.FromArgb(24, 9, 30);
            ForeColor = Color.White;

            Controls.Add(new Label { Text = "PaceLaser Desktop", Location = new Point(22, 18),
                Size = new Size(444, 34), Font = new Font("Segoe UI", 19, FontStyle.Bold) });
            status = new Label { Text = "Conectando o painel do operador…", Location = new Point(23, 65), Size = new Size(442, 66) };
            Controls.Add(status);

            start = AddButton("Iniciar novamente", 23, 142);
            open = AddButton("Abrir painel", 178, 130);
            var config = AddButton("Configuração", 321, 144);
            open.Enabled = false;
            start.Click += async delegate { await StartPanel(); };
            open.Click += delegate { OpenPage(address); };
            config.Click += delegate { OpenConfig(); };
            Controls.Add(new Label { Text = "Mantenha esta janela aberta durante a operação.", Location = new Point(23, 181), AutoSize = true });
            Shown += async delegate { await StartPanel(); };
            FormClosing += delegate { closing = true; StopOwnedServer(); };
        }

        private Button AddButton(string text, int x, int width)
        {
            var button = new Button { Text = text, Location = new Point(x, 136), Size = new Size(width, 35),
                FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(83, 9, 149), ForeColor = Color.White };
            Controls.Add(button);
            return button;
        }

        private async Task StartPanel()
        {
            if (starting) return;
            starting = true;
            start.Enabled = open.Enabled = false;
            status.Text = "Iniciando o painel do operador…";
            try
            {
                CheckFiles(folder);
                string port = Environment.GetEnvironmentVariable("PORT");
                if (String.IsNullOrEmpty(port))
                {
                    var match = Regex.Match(File.ReadAllText(Path.Combine(folder, ".env")), @"(?m)^[ \t]*PORT[ \t]*=[ \t]*['""]?([0-9]+)");
                    port = match.Success ? match.Groups[1].Value : "3000";
                }
                int number;
                if (!Int32.TryParse(port, out number) || number < 1 || number > 65535)
                    throw new InvalidOperationException("A porta do PaceLaser está inválida no .env.");
                address = "http://127.0.0.1:" + number + "/operador";

                if (!await Task.Run(() => IsPanelReady(address)))
                {
                    if (closing) return;
                    StopOwnedServer();
                    lock (errors) { errors.Clear(); }
                    server = new Process { StartInfo = NodeProcess(folder, "--env-file=.env server.cjs") };
                    server.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
                        if (e.Data == null) return;
                        lock (errors) { if (errors.Length < 3000) errors.AppendLine(e.Data); }
                    };
                    server.OutputDataReceived += delegate { };
                    try { server.Start(); }
                    catch (System.ComponentModel.Win32Exception)
                    {
                        throw new InvalidOperationException("Instale o Node.js 22 ou superior neste computador e abra o PaceLaser novamente.");
                    }
                    server.BeginErrorReadLine();
                    server.BeginOutputReadLine();

                    bool ready = false;
                    for (int attempt = 0; attempt < 180 && !closing; attempt++)
                    {
                        ready = await Task.Run(() => IsPanelReady(address));
                        if (ready || server == null || server.HasExited) break;
                        await Task.Delay(250);
                    }
                    if (closing) return;
                    if (!ready)
                    {
                        string details;
                        lock (errors) { details = errors.ToString().Trim(); }
                        StopOwnedServer();
                        if (details.Contains("EADDRINUSE"))
                            throw new InvalidOperationException("A porta está em uso por outro programa. Escolha uma porta livre no .env.");
                        if (details.Contains("OPERATOR_PASSWORD"))
                            throw new InvalidOperationException("Confira a senha de operador na configuração do PaceLaser.");
                        if (details.Contains("CLOUD_API_TOKEN"))
                            throw new InvalidOperationException("Confira a URL do Netlify e o token na configuração do PaceLaser.");
                        throw new InvalidOperationException("O painel não iniciou. Confira a configuração e se o Node.js é compatível.");
                    }
                }

                if (closing) return;
                status.Text = "Painel pronto. Entre com a senha de operador no navegador.";
                open.Enabled = true;
                OpenPage(address);
            }
            catch (Exception error)
            {
                if (!closing) status.Text = error.Message;
            }
            finally
            {
                starting = false;
                if (!closing) start.Enabled = true;
            }
        }

        private static bool IsPanelReady(string url)
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(url);
                request.Proxy = null;
                request.Timeout = request.ReadWriteTimeout = 750;
                request.AllowAutoRedirect = false;
                using (var response = (HttpWebResponse)request.GetResponse())
                using (var body = new StreamReader(response.GetResponseStream()))
                    return response.StatusCode == HttpStatusCode.OK && body.ReadToEnd().Contains("PaceLaser | Medalhas de corrida");
            }
            catch (WebException) { return false; }
        }

        private void StopOwnedServer()
        {
            Process current = server;
            server = null;
            if (current == null) return;
            try { if (!current.HasExited) current.Kill(); }
            catch (InvalidOperationException) { }
            catch (System.ComponentModel.Win32Exception) { }
            finally { current.Dispose(); }
        }

        private void OpenPage(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
            catch { status.Text = "Abra o painel manualmente no navegador em " + url; }
        }

        private void OpenConfig()
        {
            string config = Path.Combine(folder, ".env");
            try
            {
                if (!File.Exists(config)) File.Copy(Path.Combine(folder, ".env.example"), config);
                Process.Start(new ProcessStartInfo("notepad.exe", "\"" + config + "\"") { UseShellExecute = false });
            }
            catch { status.Text = "Não foi possível abrir o arquivo .env na pasta PaceLaser."; }
        }
    }
}
