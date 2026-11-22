//go:build !linux && !windows

package delivery

import (
	"errors"
	"os"
)

func lockFile(*os.File) error { return errors.New("OUTBOX_PLATFORM_UNSUPPORTED") }
