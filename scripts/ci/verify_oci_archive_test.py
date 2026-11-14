import copy
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest


script = Path(__file__).with_name("prepare-release-images.py")
spec = importlib.util.spec_from_file_location("oci_archive_target", script)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

INDEX = "application/vnd.oci.image.index.v1+json"
MANIFEST = "application/vnd.oci.image.manifest.v1+json"
ATTESTATION = "application/vnd.docker.attestation.manifest.v1+json"


class VerifyOciArchiveTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory(prefix="netguard-oci-test-")
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.serial = 0

    def make_archive(self, extra=True, change_document=None,
                     change_descriptor=None, change_index=None,
                     corrupt=False, user="65532:65532"):
        files = {}

        def blob(document, media_type):
            content = (
                document if isinstance(document, bytes)
                else json.dumps(document, sort_keys=True).encode("utf-8")
            )
            digest = hashlib.sha256(content).hexdigest()
            files["blobs/sha256/" + digest] = content
            return {
                "mediaType": media_type,
                "digest": "sha256:" + digest,
                "size": len(content),
            }

        config = blob({
            "os": "linux",
            "architecture": "amd64",
            "config": {"User": user},
        }, "application/vnd.oci.image.config.v1+json")
        runtime = blob({
            "schemaVersion": 2,
            "mediaType": MANIFEST,
            "config": config,
            "layers": [
                blob(b"fixture-layer",
                     "application/vnd.oci.image.layer.v1.tar+gzip"),
            ],
        }, MANIFEST)
        empty_config = blob({}, "application/vnd.oci.empty.v1+json")
        empty_config["data"] = "e30="

        def attestation(kind):
            evidence = blob({
                "_type": "https://in-toto.io/Statement/v1",
                "subject": [{
                    "name": "fixture",
                    "digest": {"sha256": runtime["digest"][7:]},
                }],
                "predicateType": "https://slsa.dev/provenance/v1",
                "predicate": {"fixture": kind},
            }, "application/vnd.in-toto+json")
            return {
                "schemaVersion": 2,
                "mediaType": MANIFEST,
                "artifactType": ATTESTATION,
                "config": copy.deepcopy(empty_config),
                "layers": [evidence],
                "subject": copy.deepcopy(runtime),
            }

        embedded = blob(attestation("embedded"), MANIFEST)
        embedded.update({
            "platform": {"os": "unknown", "architecture": "unknown"},
            "annotations": {
                "vnd.docker.reference.type": "attestation-manifest",
                "vnd.docker.reference.digest": runtime["digest"],
            },
        })
        runtime_child = copy.deepcopy(runtime)
        runtime_child["platform"] = {
            "os": "linux", "architecture": "amd64",
        }
        approved = blob({
            "schemaVersion": 2,
            "mediaType": INDEX,
            "manifests": [runtime_child, embedded],
        }, INDEX)
        index = {
            "schemaVersion": 2,
            "mediaType": INDEX,
            "manifests": [approved],
        }

        if extra:
            document = attestation("referrer")
            if change_document:
                change_document(document)
            descriptor = blob(document, MANIFEST)
            descriptor.update({
                "artifactType": ATTESTATION,
                "annotations": {
                    "io.containerd.manifest.subject": runtime["digest"],
                },
            })
            if change_descriptor:
                change_descriptor(descriptor)
            index["manifests"].append(descriptor)

        if change_index:
            change_index(index)
        if corrupt:
            files["blobs/sha256/" + runtime["digest"][7:]] += b"changed"

        files["index.json"] = json.dumps(index).encode("utf-8")
        files["oci-layout"] = b'{"imageLayoutVersion":"1.0.0"}'
        files["manifest.json"] = json.dumps([{
            "Config": "blobs/sha256/" + config["digest"][7:],
            "RepoTags": None,
            "Layers": [],
        }]).encode("utf-8")

        self.serial += 1
        archive = self.root / f"image-{self.serial}.tar"
        with tarfile.open(archive, "w") as package:
            for name, content in files.items():
                entry = tarfile.TarInfo(name)
                entry.size = len(content)
                package.addfile(entry, io.BytesIO(content))
        return archive, approved["digest"]

    def verify(self, **options):
        archive, expected_id = self.make_archive(**options)
        module.verify_oci_archive(
            archive, expected_id, options.get("user", "65532:65532"),
        )

    def test_accepts_existing_single_root_format(self):
        self.verify(extra=False)

    def test_accepts_related_referrer_for_both_users(self):
        for user in ("65532:65532", "101:101"):
            with self.subTest(user=user):
                self.verify(user=user)

    def test_accepts_approved_index_in_any_position(self):
        self.verify(change_index=lambda d: d["manifests"].reverse())

    def test_rejects_invalid_extra_descriptors(self):
        cases = [
            ({"annotations": {
                "io.containerd.manifest.subject": "sha256:" + "f" * 64,
            }}, "Descriptor adicional"),
            ({"mediaType": INDEX}, "Descriptor adicional"),
            ({"artifactType": "unexpected"}, "Descriptor adicional"),
            ({"urls": ["https://example.invalid/blob"]},
             "Descriptor adicional"),
            ({"annotations": {
                "org.opencontainers.image.ref.name": "unapproved:tag",
            }}, "Descriptor adicional"),
            ({"digest": "sha256:" + "f" * 64}, "Blob OCI ausente"),
            ({"size": 1}, "Blob OCI ausente"),
        ]
        for change, reason in cases:
            with self.subTest(change=change):
                with self.assertRaisesRegex(ValueError, reason):
                    self.verify(
                        change_descriptor=lambda d: d.update(change),
                    )

    def test_rejects_invalid_extra_documents(self):
        cases = [
            lambda d: d.update(schemaVersion=True),
            lambda d: d.update(mediaType=INDEX),
            lambda d: d.update(artifactType="unexpected"),
            lambda d: d["subject"].update(digest="sha256:" + "f" * 64),
            lambda d: d["subject"].update(size=1),
        ]
        for number, change in enumerate(cases):
            with self.subTest(case=number):
                with self.assertRaisesRegex(ValueError,
                                            "Attestation adicional"):
                    self.verify(change_document=change)

    def test_rejects_invalid_attestation_config(self):
        cases = [
            {"mediaType": "application/vnd.oci.image.config.v1+json"},
            {"data": "invalid"},
            {"urls": ["https://example.invalid/config"]},
        ]
        for change in cases:
            with self.subTest(change=change):
                with self.assertRaisesRegex(ValueError,
                                            "Configuración de attestation"):
                    self.verify(change_document=lambda d:
                                d["config"].update(change))

    def test_rejects_invalid_attestation_layers(self):
        for change in (
            {"mediaType": "application/vnd.oci.image.layer.v1.tar+gzip"},
            {"urls": ["https://example.invalid/layer"]},
        ):
            with self.subTest(change=change):
                with self.assertRaisesRegex(ValueError,
                                            "Capa de attestation"):
                    self.verify(change_document=lambda d:
                                d["layers"][0].update(change))
        with self.assertRaisesRegex(ValueError, "contener evidencias"):
            self.verify(change_document=lambda d: d.update(layers=[]))

    def test_rejects_duplicate_root_digest(self):
        with self.assertRaisesRegex(ValueError, "duplicados"):
            self.verify(change_index=lambda d:
                        d["manifests"].append(copy.deepcopy(
                            d["manifests"][0])))

    def test_rejects_missing_approved_index(self):
        with self.assertRaisesRegex(ValueError, "único índice"):
            self.verify(change_index=lambda d: d["manifests"].pop(0))

    def test_rejects_additional_unapproved_index(self):
        def change(index):
            other = copy.deepcopy(index["manifests"][0])
            other["digest"] = "sha256:" + "f" * 64
            index["manifests"].append(other)

        with self.assertRaisesRegex(ValueError, "Descriptor adicional"):
            self.verify(change_index=change)

    def test_rejects_corrupt_blob(self):
        with self.assertRaisesRegex(ValueError, "Blob OCI corrupto"):
            self.verify(corrupt=True)

    def test_preserves_approved_identity_and_user_checks(self):
        archive, expected_id = self.make_archive()
        with self.assertRaisesRegex(ValueError, "único índice"):
            module.verify_oci_archive(
                archive, "sha256:" + "f" * 64, "65532:65532",
            )
        with self.assertRaisesRegex(ValueError, "usuario de ejecución"):
            module.verify_oci_archive(archive, expected_id, "0:0")


if __name__ == "__main__":
    unittest.main()