$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$script:pt = [Globalization.CultureInfo]::CurrentUICulture.Name -like 'pt*'
function L($en, $br) { if ($script:pt) {return $br}; return $en }
function Confirm-Action($title,$body) {
    return [Windows.Forms.MessageBox]::Show($form,$body,$title,'YesNo','Question') -eq 'Yes'
}
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'RealWave.lnk'
$ws = New-Object -ComObject WScript.Shell
$icon = Join-Path (Split-Path $env:RW_EXE) 'Resources\RealWave.ico'
if ($env:RW_SETUP_SHORTCUT -eq '1') {
    $link = $ws.CreateShortcut($shortcut)
    if (!$link.TargetPath -or $link.TargetPath -eq $env:RW_EXE -or
        ((Split-Path (Split-Path $link.TargetPath)) -eq (Split-Path (Split-Path $env:RW_EXE)) -and
        (Split-Path $link.TargetPath -Leaf) -eq 'RealWave.exe')) {
        $link.TargetPath = $env:RW_EXE
        $link.WorkingDirectory = Split-Path $env:RW_EXE
        $link.IconLocation = "$icon,0"
        $link.Save()
    }
}
function Color($hex) { return [Drawing.ColorTranslator]::FromHtml("#$hex") }
$form = New-Object Windows.Forms.Form
$form.Text = 'RealWave'
$form.ClientSize = New-Object Drawing.Size(568,475)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.BackColor = Color '101712'
$form.Icon = New-Object Drawing.Icon($icon)
function Control($type,$x,$y,$w,$h,$size,$text,$color) {
    $c = New-Object "Windows.Forms.$type"
    $c.Location = New-Object Drawing.Point($x,$y)
    $c.Size = New-Object Drawing.Size($w,$h)
    $c.Font = New-Object Drawing.Font('Segoe UI',$size)
    $c.Text = $text
    $c.ForeColor = Color $color
    $form.Controls.Add($c)
    return $c
}
$brand = Control Label 28 18 380 44 22 'RealWave' 'c5ee95'
$build = Control Label 442 30 100 23 10 ("v"+$env:RW_VERSION) 'a7b6a7'
$build.TextAlign = 'MiddleRight'
$caption = Control Label 30 84 505 22 10 'SPOTIFY DESKTOP' 'c5ee95'
$heading = Control Label 27 110 518 42 18 '' 'f0f7ef'
$detail = Control Label 30 157 510 67 10 '' 'cddace'
$progress = Control ProgressBar 32 226 504 4 10 '' 'c5ee95'
$progress.Style = 'Marquee'
$buttons = @()
for ($i=0;$i -lt 6;$i++) {
    $x = 30+260*($i%2)
    $y = 246+56*[math]::Floor($i/2)
    $b = Control Button $x $y 248 44 10 '' 'e5f0e5'
    $b.BackColor = Color '213027'
    $b.FlatStyle = 'Flat'
    $b.FlatAppearance.BorderSize = 0
    $b.Tag = $i
    $b.Add_Click({ Action $this.Tag })
    $buttons += $b
}
$buttons[0].BackColor = Color 'c5ee95'
$buttons[0].ForeColor = Color '101712'
$language = Control Label 30 422 110 26 10 '' 'cddace'
$choice = Control ComboBox 149 419 168 30 10 '' '101712'
$choice.DropDownStyle = 'DropDownList'
$choice.Add_SelectionChangeCommitted({ Request ('lang-'+@('auto','pt','en')[$choice.SelectedIndex]) })
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 160
$script:busy = $false
$script:state = $null
$form.Add_FormClosing({param($sender,$e) if($script:busy){$e.Cancel=$true}})
function Display($s) {
    $script:state = $s
    $script:busy = $false
    $progress.Visible = $false
    if ($s) { $script:pt = $s.pt }
    $caption.Text = "SPOTIFY DESKTOP   ·   "+$s.spotify
    $caption.ForeColor = if (!$s -or $s.error -or $s.warning -or $s.blocked) {Color 'ffce83'} else {Color 'c5ee95'}
    $heading.Text = if ($s) {$s.heading} else {L 'Setup interrupted' 'Instalação interrompida'}
    $detail.Text = if ($s) {$s.message} else {L 'The runtime could not start. Check the connection and retry.' 'Falha ao preparar componentes. Verifique a conexão e tente novamente.'}
    $names = if ($script:pt) { @('Tentar novamente','Verificar atualizações','Reparar instalação','Restaurar Spotify','Relatar problema','Desinstalar RealWave') } else { @('Retry','Check for updates','Repair installation','Restore Spotify','Report a problem','Uninstall RealWave') }
    if ($s) {$names[0]=$s.primary}
    for ($i=0;$i -lt 6;$i++) {
        $buttons[$i].Text=$names[$i]
        $buttons[$i].Enabled=($i -eq 0 -or $i -eq 4 -or $null -ne $s)
    }
    $buttons[2].Enabled=[bool]$s.repair
    $buttons[3].Enabled=[bool]$s.restore
    $language.Text=L 'Language' 'Idioma'
    $choice.Enabled=($null -ne $s)
    $choice.Items.Clear()
    $choice.Items.AddRange(@((L 'Automatic' 'Automático'),'Português (Brasil)','English'))
    $choice.SelectedIndex=if($s.preference -eq 'pt'){1}elseif($s.preference -eq 'en'){2}else{0}
    if ($s.url -and $s.url.StartsWith('https://github.com/CiprianoAugusto/RealWave/releases/') -and (Confirm-Action $s.heading $s.message)) {Start-Process -FilePath $s.url}
    if ($s.removed) {
        $bin = (New-Object -ComObject Shell.Application).Namespace(10)
        if ((Test-Path -LiteralPath $shortcut) -and $ws.CreateShortcut($shortcut).TargetPath -eq $env:RW_EXE) { $bin.MoveHere($shortcut,4) }
        $env:RW_PID = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
        $cleanup = 'Wait-Process -Id $env:RW_PID -ErrorAction SilentlyContinue; $bin=(New-Object -ComObject Shell.Application).Namespace(10); $bin.MoveHere((Split-Path $env:RW_EXE),4)'
        Start-Process -FilePath "$PSHOME\powershell.exe" -WorkingDirectory $env:LOCALAPPDATA -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-STA','-Command',$cleanup)
        $form.Close()
    }
}
function Action($index) {
    $s=$script:state
    if ($index -eq 4) {
        $body=L 'Open a draft on GitHub with app and system versions and a diagnostic code? Review before posting. No login or listening data is included.' 'Abrir rascunho no GitHub com versões e código técnico? Revise antes de enviar. Não inclui login nem histórico musical.'
        if (Confirm-Action $buttons[4].Text $body) {
            $url='https://github.com/CiprianoAugusto/RealWave/issues/new'
            if ($s.report -and $s.report.StartsWith($url)) {$url=$s.report}
            Start-Process -FilePath $url
        }
        return
    }
    $action=@('status','updates','repair','restore','report','uninstall')[$index]
    if ($index -eq 0 -and $s) {$action=$s.action}
    if ($index -in 2,3,5 -or ($action -eq 'launch' -and !$s.legacy -and !$s.installed)) {
        $body=if ($index -eq 5) { L 'Quit Spotify first. Restore its original interface and move this RealWave app to the Recycle Bin? Your library and settings will stay on this computer.' 'Encerre o Spotify primeiro. Restaurar a interface original e enviar esta versão do RealWave à Lixeira? Sua biblioteca e preferências serão mantidas.' } else { L 'Quit Spotify first. Continue with the interface change? The original files will be preserved.' 'Encerre o Spotify primeiro. Continuar com a alteração da interface? Os arquivos originais serão preservados.' }
        if (!(Confirm-Action $buttons[$index].Text $body)) {return}
    }
    Request $action
}
function Request($action) {
    if ($script:busy) {return}
    $script:busy=$true
    foreach ($b in $buttons){$b.Enabled=$false}
    $choice.Enabled=$false
    $progress.Visible=$true
    $heading.Text=L 'Checking RealWave…' 'Verificando o RealWave…'
    $detail.Text=L 'Preparing local components. First launch requires internet access.' 'Preparando componentes locais. A primeira abertura exige conexão à internet.'
    $p=New-Object Diagnostics.ProcessStartInfo
    $p.FileName="$env:SystemRoot\System32\cmd.exe"
    $p.WorkingDirectory=Join-Path (Split-Path $env:RW_EXE) 'Resources'
    $p.Arguments='/D /S /C ""Start RealWave.cmd" --manager"'
    $p.EnvironmentVariables['REALWAVE_ACTION']=$action
    $p.EnvironmentVariables['RW_LOCALE']=[Globalization.CultureInfo]::CurrentUICulture.Name
    $p.UseShellExecute=$false
    $p.CreateNoWindow=$true
    $p.RedirectStandardOutput=$true
    $p.RedirectStandardError=$true
    $p.StandardOutputEncoding=[Text.Encoding]::UTF8
    try {
        $script:job=[Diagnostics.Process]::Start($p)
        $script:stdout=$script:job.StandardOutput.ReadToEndAsync()
        $script:stderr=$script:job.StandardError.ReadToEndAsync()
        $timer.Start()
    } catch {Display $null}
}
$timer.Add_Tick({
    if (!$script:job.HasExited -or !$script:stdout.IsCompleted -or !$script:stderr.IsCompleted) {return}
    $timer.Stop()
    $script:job.Dispose()
    $result=$null
    try {
        $row=$script:stdout.Result.Split([char]10) | Where-Object { $_.StartsWith('RWUI ') } | Select-Object -Last 1
        if ($row) { $result=$row.Substring(5) | ConvertFrom-Json }
    } catch {}
    Display $result
})
$form.Add_Shown({Request 'status'})
[void]$form.ShowDialog()
