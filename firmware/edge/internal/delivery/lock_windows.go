package delivery

import (
	"os"
	"syscall"
	"unsafe"
)

func lockFile(f *os.File) error {
	var overlap syscall.Overlapped
	proc := syscall.NewLazyDLL("kernel32.dll").NewProc("LockFileEx")
	ok, _, e := proc.Call(f.Fd(), 3, 0, 1, 0, uintptr(unsafe.Pointer(&overlap)))
	if ok == 0 {
		return e
	}
	return nil
}
