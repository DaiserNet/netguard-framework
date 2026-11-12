import importlib.util
import json
from pathlib import Path
import subprocess
import unittest
from unittest import mock


script = Path(__file__).with_name("prepare-release-images.py")
spec = importlib.util.spec_from_file_location("release_images_load_target", script)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class LoadPreparedImagesTests(unittest.TestCase):
    def setUp(self):
        self.prepared = {
            "backend_tar": "backend.tar",
            "frontend_tar": "frontend.tar",
            "backend_image_id": "sha256:" + "1" * 64,
            "frontend_image_id": "sha256:" + "2" * 64,
        }
        self.users = {
            "backend": "65532:65532",
            "frontend": "101:101",
        }
        self.events = []

        patcher = mock.patch.object(
            module,
            "verify_oci_archive",
            side_effect=lambda archive, image_id, user:
                self.events.append(("verify", archive)),
        )
        self.verify = patcher.start()
        self.addCleanup(patcher.stop)

    def docker_mock(self, change_inspection=None):
        def respond(args):
            self.events.append(("docker", args[1]))

            if args[:2] == ["image", "load"]:
                self.assertEqual(args[2], "--input")
                self.assertEqual(len(args), 4)
                self.assertIn(args[3], ["backend.tar", "frontend.tar"])
                return ""

            self.assertEqual(args[:3], ["image", "inspect", "--format"])
            self.assertEqual(len(args), 5)
            component = next(
                name for name in self.users
                if self.prepared[name + "_image_id"] == args[-1]
            )
            inspected = {
                "id": self.prepared[component + "_image_id"],
                "os": "linux",
                "architecture": "amd64",
                "user": self.users[component],
            }
            if change_inspection:
                change_inspection(component, inspected)
            return json.dumps(inspected)

        return mock.Mock(side_effect=respond)

    def test_verifies_both_archives_before_importing(self):
        docker = self.docker_mock()
        result = module.load_prepared_images(self.prepared, docker=docker)

        self.assertEqual(result, {
            "backend": self.prepared["backend_image_id"],
            "frontend": self.prepared["frontend_image_id"],
        })
        self.assertEqual(self.verify.call_args_list, [
            mock.call("backend.tar", self.prepared["backend_image_id"],
                      "65532:65532"),
            mock.call("frontend.tar", self.prepared["frontend_image_id"],
                      "101:101"),
        ])
        self.assertEqual(self.events, [
            ("verify", "backend.tar"),
            ("verify", "frontend.tar"),
            ("docker", "load"),
            ("docker", "inspect"),
            ("docker", "load"),
            ("docker", "inspect"),
        ])

    def test_invalid_archive_blocks_all_docker_calls(self):
        for rejected in ("backend.tar", "frontend.tar"):
            with self.subTest(archive=rejected):
                def verify(archive, image_id, user):
                    if archive == rejected:
                        raise ValueError("TAR rechazado")

                self.verify.side_effect = verify
                docker = self.docker_mock()

                with self.assertRaisesRegex(ValueError, "TAR rechazado"):
                    module.load_prepared_images(self.prepared, docker=docker)
                docker.assert_not_called()

    def test_rejects_changed_identity_platform_or_user(self):
        cases = [
            ("id", "sha256:" + "0" * 64, "ID aprobado"),
            ("os", "windows", "otra plataforma"),
            ("architecture", "arm64", "otra plataforma"),
            ("user", "0:0", "otro usuario"),
        ]
        for component in ("backend", "frontend"):
            for field, value, reason in cases:
                with self.subTest(component=component, field=field):
                    def change(current, inspected):
                        if current == component:
                            inspected[field] = value

                    docker = self.docker_mock(change)
                    with self.assertRaisesRegex(
                        ValueError, reason + ": " + component
                    ):
                        module.load_prepared_images(
                            self.prepared, docker=docker
                        )

    def test_propagates_docker_errors_and_timeouts(self):
        errors = [
            subprocess.CalledProcessError(1, ["docker", "image", "load"]),
            subprocess.TimeoutExpired(["docker", "image", "load"], 1),
        ]
        for error in errors:
            with self.subTest(error=type(error).__name__):
                docker = mock.Mock(side_effect=error)
                with self.assertRaises(type(error)):
                    module.load_prepared_images(
                        self.prepared, docker=docker
                    )
                docker.assert_called_once()

    def test_rejects_invalid_inspection_json(self):
        docker = self.docker_mock()
        normal_response = docker.side_effect

        def respond(args):
            if args[:2] == ["image", "inspect"]:
                return "not-json"
            return normal_response(args)

        docker.side_effect = respond
        with self.assertRaises(json.JSONDecodeError):
            module.load_prepared_images(self.prepared, docker=docker)


if __name__ == "__main__":
    unittest.main()