param([switch]$Bootstrap,[switch]$Editorial)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
$form=New-Object Windows.Forms.Form
$form.Text='Clinica Racing Team | Configuración local'
$form.Width=490
$form.Height=210
$form.StartPosition='CenterScreen'
$form.TopMost=$true
$label=New-Object Windows.Forms.Label
$label.Text=if($Bootstrap -or $Editorial){'Backend local: correo y clave (12 caracteres como minimo)'}else{'PostgreSQL local 127.0.0.1:5432 | Clave de postgres'}
$label.SetBounds(16,14,450,24)
$email=New-Object Windows.Forms.TextBox
$email.SetBounds(16,42,430,24)
$email.Visible=($Bootstrap -or $Editorial)
$secret=New-Object Windows.Forms.TextBox
$secret.UseSystemPasswordChar=$true
$secret.SetBounds(16,74,430,24)
$ok=New-Object Windows.Forms.Button
$ok.Text='Continuar'
$ok.SetBounds(330,110,110,30)
$ok.DialogResult='OK'
$form.AcceptButton=$ok
$form.Controls.AddRange(@($label,$email,$secret,$ok))
try{
if($form.ShowDialog() -ne 'OK' -or !$secret.Text){throw 'Entrada cancelada'}
$OutputEncoding=New-Object Text.UTF8Encoding($false)
if($Bootstrap -or $Editorial){
& .\node_modules\.bin\tsx.cmd src/database/catalog-cli.ts verify
if($LASTEXITCODE){throw 'Entorno no verificado'}
if($Bootstrap){
@{email=$email.Text;password=$secret.Text}|ConvertTo-Json -Compress| & .\node_modules\.bin\tsx.cmd src/modules/identity/bootstrap.ts
if($LASTEXITCODE){throw 'Bootstrap detenido'}
}
@{email=$email.Text;password=$secret.Text}|ConvertTo-Json -Compress| & .\node_modules\.bin\tsx.cmd src/database/catalog-cli.ts editorial
}else{
@{password=$secret.Text}|ConvertTo-Json -Compress|node scripts/provision.mjs
}
if($LASTEXITCODE){throw 'No se completó la inicialización'}
}finally{$secret.Clear();$form.Dispose()}
