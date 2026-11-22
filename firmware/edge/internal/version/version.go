// Package version reports the software version and actual build target.
package version

import (
	"fmt"
	"runtime"
)

const Version = "0.11.0"

// Commit can be set at build time with -ldflags -X. A local, untagged build
// deliberately reports unknown instead of claiming a release revision.
var Commit = "unknown"

type Info struct {
	Version   string
	Commit    string
	GoVersion string
	OS        string
	Arch      string
}

func Current() Info {
	return Info{Version, Commit, runtime.Version(), runtime.GOOS, runtime.GOARCH}
}

func (i Info) String() string {
	return fmt.Sprintf("ng-edge version=%s commit=%s go=%s os=%s arch=%s",
		i.Version, i.Commit, i.GoVersion, i.OS, i.Arch)
}
