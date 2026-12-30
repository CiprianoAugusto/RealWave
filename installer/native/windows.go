//go:build windows

// RealWave Setup and per-user launcher. No elevated rights or system PATH changes.
package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

//go:embed payload.zip
var payload []byte

//go:embed manager.ps1
var manager string

var version string
var windows = syscall.NewLazyDLL("user32.dll")
var language, _, _ = syscall.NewLazyDLL("kernel32.dll").NewProc("GetUserDefaultUILanguage").Call()

func tr(en, pt string) string {
	if language&0x3ff == 0x16 {
		return pt
	}
	return en
}

func message(body string, flags uintptr) bool {
	msg, _ := syscall.UTF16PtrFromString(body)
	title, _ := syscall.UTF16PtrFromString("RealWave " + version)
	result, _, _ := windows.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(msg)), uintptr(unsafe.Pointer(title)), flags)
	return result == 6
}

func install(root, exe string) error {
	zipReader, err := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(root), 0755); err != nil {
		return err
	}
	_, err = os.Stat(root)
	fresh := os.IsNotExist(err)
	if !fresh && err != nil {
		return err
	}
	stage := root
	if fresh {
		stage, err = os.MkdirTemp(filepath.Dir(root), "setup-")
		if err != nil {
			return err
		}
	}
	put := func(name string, data []byte) error {
		file := filepath.Join(stage, name)
		if !fresh {
			local, e := os.ReadFile(file)
			if e != nil || !bytes.Equal(data, local) {
				return errors.New("installation contents differ")
			}
			return nil
		}
		if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
			return err
		}
		f, e := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
		if e != nil {
			return e
		}
		_, e = f.Write(data)
		closeErr := f.Close()
		if e != nil {
			return e
		}
		return closeErr
	}
	for _, file := range zipReader.File {
		name := filepath.FromSlash(file.Name)
		if !filepath.IsLocal(name) || !file.Mode().IsRegular() {
			return errors.New("invalid file")
		}
		src, e := file.Open()
		if e != nil {
			return e
		}
		content, e := io.ReadAll(src)
		src.Close()
		if e != nil {
			return e
		}
		if e = put(filepath.Join("Resources", name), content); e != nil {
			return e
		}
	}
	self, err := os.ReadFile(exe)
	if err != nil {
		return err
	}
	if err = put("RealWave.exe", self); err != nil {
		return err
	}
	if fresh {
		return os.Rename(stage, root)
	}
	return nil
}

func run() error {
	me, err := os.Executable()
	if err != nil {
		return err
	}
	base, err := os.UserCacheDir()
	if err != nil || !filepath.IsAbs(base) {
		return errors.New("local app data unavailable")
	}
	root := filepath.Join(base, "Programs", "RealWave", version)
	exe := filepath.Join(root, "RealWave.exe")
	if !strings.EqualFold(me, exe) {
		if !message(tr("Install RealWave for this account and add it to the Start menu? The first launch downloads a verified runtime. Spotify is changed only after confirmation.", "Instalar o RealWave nesta conta e adicioná-lo ao menu Iniciar? A primeira abertura baixa componentes verificados. O Spotify só será alterado após confirmação."), 0x24) {
			return nil
		}
		if err = install(root, me); err != nil {
			return err
		}
		cmd := exec.Command(exe, "--installed")
		cmd.Dir = root
		return cmd.Start()
	}
	shell := filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	cmd := exec.Command(shell, "-NoProfile", "-NonInteractive", "-STA", "-Command", manager)
	cmd.Dir = filepath.Join(root, "Resources")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	cmd.Env = append(os.Environ(), "RW_EXE="+exe, "RW_VERSION="+version)
	if len(os.Args) == 2 && os.Args[1] == "--installed" {
		cmd.Env = append(cmd.Env, "RW_SETUP_SHORTCUT=1")
	}
	return cmd.Run()
}

func main() {
	if run() != nil {
		message(tr("Could not start RealWave. Check free space, access to Windows PowerShell and the installation folder. If a different copy exists, move it to the Recycle Bin before reinstalling this version.", "Falha ao abrir o RealWave. Verifique o espaço livre, o acesso ao Windows PowerShell e a pasta de instalação. Se existir uma cópia diferente, mova-a para a Lixeira antes de reinstalar esta versão."), 0x10)
	}
}
