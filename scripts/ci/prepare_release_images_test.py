import hashlib
import importlib.util
import json
from pathlib import Path
import stat
import tempfile
import unittest
import zipfile


module_path = Path(__file__).with_name("prepare-release-images.py")
spec = importlib.util.spec_from_file_location("prepare_release_images", module_path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PrepareImagesTests(unittest.TestCase):
    def setUp(self):
        self.parent = Path(tempfile.gettempdir()).resolve(strict=True)
        self.workspace = tempfile.TemporaryDirectory(
            prefix="netguard-prepare-test-", dir=self.parent
        )
        self.root = Path(self.workspace.name)
        self.addCleanup(self.cleanup_workspace)
        self.serial = 0
        self.expected = {
            "repository": "DaiserNet/netguard-framework",
            "sha": "a" * 40,
            "runId": "100",
            "runAttempt": "1",
        }

    def cleanup_workspace(self):
        self.assertEqual(self.root.parent, self.parent)
        self.assertTrue(stat.S_ISDIR(self.root.lstat().st_mode))
        self.assertFalse(self.root.is_symlink())
        self.assertEqual(self.root.resolve(strict=True), self.root)
        self.assertRegex(self.root.name, r"^netguard-prepare-test-[A-Za-z0-9_-]+$")
        self.workspace.cleanup()

    def manifest(self):
        return {
            "schemaVersion": 1,
            "source": {
                **self.expected,
                "event": "push",
                "ref": "refs/heads/main",
            },
            "platform": "linux/amd64",
            "trivyImage": "aquasec/trivy:0.76.1@sha256:" + "c" * 64,
            "images": {
                component: {
                    "archive": component + ".tar",
                    "sourceTag": "netguard-" + component + ":container-check",
                    "imageId": "sha256:" + digit * 64,
                    "smokeContainerId": digit * 64,
                }
                for component, digit in (("backend", "1"), ("frontend", "2"))
            },
        }

    @staticmethod
    def checksums(files):
        files["SHA256SUMS"] = "".join(
            hashlib.sha256(files[name]).hexdigest() + "  " + name + "\n"
            for name in ("backend.tar", "frontend.tar", "manifest.json")
        ).encode("ascii")

    def make_zip(self, manifest=None, change_files=None,
                 symlink=None, duplicate=False):
        self.serial += 1
        archive = self.root / f"case-{self.serial}.zip"
        destination = self.root / f"images-{self.serial}"
        files = {
            "backend.tar": b"backend ficticio",
            "frontend.tar": b"frontend ficticio",
            "manifest.json": json.dumps(
                self.manifest() if manifest is None else manifest
            ).encode("utf-8"),
        }
        self.checksums(files)
        if change_files:
            change_files(files)

        with zipfile.ZipFile(archive, "w") as package:
            for name, content in files.items():
                entry = zipfile.ZipInfo(name)
                entry.create_system = 3
                entry.compress_type = zipfile.ZIP_DEFLATED
                file_type = stat.S_IFLNK if name == symlink else stat.S_IFREG
                entry.external_attr = (file_type | 0o600) << 16
                package.writestr(entry, content)
            if duplicate:
                with self.assertWarnsRegex(UserWarning, "Duplicate name"):
                    package.writestr("backend.tar", files["backend.tar"])

        digest = "sha256:" + hashlib.sha256(archive.read_bytes()).hexdigest()
        return archive, destination, digest

    def prepare(self, package):
        archive, destination, digest = package
        return module.prepare_images(
            archive, destination, self.expected, digest
        )

    def test_valid_package(self):
        package = self.make_zip()
        result = self.prepare(package)
        destination = package[1]

        self.assertEqual(
            {item.name for item in destination.iterdir()},
            {"backend.tar", "frontend.tar", "manifest.json", "SHA256SUMS"},
        )
        self.assertEqual((destination / "backend.tar").read_bytes(),
                         b"backend ficticio")
        self.assertEqual(result["backend_image_id"], "sha256:" + "1" * 64)
        self.assertEqual(Path(result["frontend_tar"]),
                         destination / "frontend.tar")

    def test_wrong_zip_digest_before_extraction(self):
        archive, destination, _ = self.make_zip()
        with self.assertRaisesRegex(ValueError, "ZIP cambió"):
            module.prepare_images(
                archive, destination, self.expected, "sha256:" + "0" * 64
            )
        self.assertFalse(destination.exists())

    def test_unexpected_missing_and_unsafe_names(self):
        cases = [
            (None, "extra.txt"),
            ("frontend.tar", None),
            ("backend.tar", "../backend.tar"),
            ("backend.tar", r"..\backend.tar"),
            ("backend.tar", str(self.root / "outside.tar")),
        ]
        for old, new in cases:
            with self.subTest(old=old, new=new):
                def change(files):
                    if old is None:
                        files[new] = b"extra"
                    elif new is None:
                        files.pop(old)
                    else:
                        files[new] = files.pop(old)

                package = self.make_zip(change_files=change)
                with self.assertRaisesRegex(ValueError, "cuatro archivos"):
                    self.prepare(package)
                self.assertFalse(package[1].exists())
                self.assertFalse((self.root / "backend.tar").exists())
                self.assertFalse((self.root / "outside.tar").exists())

    def test_symlink_entry(self):
        package = self.make_zip(symlink="backend.tar")
        with self.assertRaisesRegex(ValueError, "tipo no permitido"):
            self.prepare(package)
        self.assertFalse(package[1].exists())

    def test_duplicate_zip_entry(self):
        package = self.make_zip(duplicate=True)
        with self.assertRaisesRegex(ValueError, "cuatro archivos"):
            self.prepare(package)

    def test_corrupted_payloads(self):
        for name in ("backend.tar", "frontend.tar", "manifest.json"):
            with self.subTest(file=name):
                def change(files):
                    files[name] += b"alterado"

                with self.assertRaisesRegex(
                    ValueError, "Hash incorrecto: " + module.re.escape(name)
                ):
                    self.prepare(self.make_zip(change_files=change))

    def test_duplicate_checksum(self):
        def change(files):
            lines = files["SHA256SUMS"].decode("ascii").splitlines()
            files["SHA256SUMS"] = (
                lines[0] + "\n" + lines[0] + "\n" + lines[2] + "\n"
            ).encode("ascii")

        with self.assertRaisesRegex(ValueError, "Entrada duplicada"):
            self.prepare(self.make_zip(change_files=change))

    def test_unsafe_checksum_path(self):
        def change(files):
            files["SHA256SUMS"] = files["SHA256SUMS"].replace(
                b"  backend.tar", b"  ../backend.tar"
            )

        with self.assertRaisesRegex(ValueError, "Entrada inválida"):
            self.prepare(self.make_zip(change_files=change))

    def test_source_mismatches(self):
        for key, value in {
            "repository": "Other/repository",
            "sha": "b" * 40,
            "runId": "101",
            "runAttempt": "2",
        }.items():
            with self.subTest(field=key):
                manifest = self.manifest()
                manifest["source"][key] = value
                with self.assertRaisesRegex(ValueError, "procedencia no coincide"):
                    self.prepare(self.make_zip(manifest=manifest))

    def test_wrong_event_and_branch(self):
        for key, value in {
            "event": "pull_request",
            "ref": "refs/heads/develop",
        }.items():
            with self.subTest(field=key):
                manifest = self.manifest()
                manifest["source"][key] = value
                with self.assertRaises(ValueError):
                    self.prepare(self.make_zip(manifest=manifest))

    def test_invalid_manifest_metadata(self):
        for key, value in [
            ("schemaVersion", 2),
            ("schemaVersion", True),
            ("platform", "linux/arm64"),
            ("trivyImage", "aquasec/trivy:0.76.1"),
        ]:
            with self.subTest(field=key, value=value):
                manifest = self.manifest()
                manifest[key] = value
                with self.assertRaises(ValueError):
                    self.prepare(self.make_zip(manifest=manifest))

    def test_invalid_image_metadata(self):
        for key, value in [
            ("archive", "../backend.tar"),
            ("imageId", "sha256:" + "g" * 64),
            ("sourceTag", "otra-imagen:latest"),
            ("smokeContainerId", "incorrecto"),
        ]:
            with self.subTest(field=key):
                manifest = self.manifest()
                manifest["images"]["backend"][key] = value
                with self.assertRaises(ValueError):
                    self.prepare(self.make_zip(manifest=manifest))

    def test_duplicate_json_key_with_valid_checksums(self):
        def change(files):
            text = files["manifest.json"].decode("utf-8")
            files["manifest.json"] = text.replace(
                '"schemaVersion": 1',
                '"schemaVersion": 1, "schemaVersion": 1',
                1,
            ).encode("utf-8")
            self.checksums(files)

        with self.assertRaisesRegex(ValueError, "Clave JSON duplicada"):
            self.prepare(self.make_zip(change_files=change))

    def test_existing_destination_is_preserved(self):
        package = self.make_zip()
        destination = package[1]
        destination.mkdir()
        marker = destination / "keep.txt"
        marker.write_bytes(b"conservar")

        with self.assertRaises(FileExistsError):
            self.prepare(package)
        self.assertEqual(marker.read_bytes(), b"conservar")
        self.assertEqual({item.name for item in destination.iterdir()},
                         {"keep.txt"})


if __name__ == "__main__":
    unittest.main()