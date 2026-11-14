import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import zipfile
import subprocess
import tarfile

FILES = ("backend.tar", "frontend.tar", "manifest.json", "SHA256SUMS")
PAYLOADS = FILES[:3]


def check(condition, message):
    if not condition:
        raise ValueError(message)


def matches(pattern, value):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def sha256_file(file):
    digest = hashlib.sha256()
    with Path(file).open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        check(key not in result, "Clave JSON duplicada: " + key)
        result[key] = value
    return result


def prepare_images(archive, destination, expected_source, expected_digest):
    archive = Path(archive)
    destination = Path(destination)

    for key, pattern in {
        "repository": r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+",
        "sha": r"[a-f0-9]{40}",
        "runId": r"[1-9][0-9]*",
        "runAttempt": r"[1-9][0-9]*",
    }.items():
        check(matches(pattern, expected_source.get(key)),
              "Contexto esperado inválido: " + key)

    check(matches(r"sha256:[a-f0-9]{64}", expected_digest),
          "Digest esperado inválido.")
    check("sha256:" + sha256_file(archive) == expected_digest,
          "El ZIP cambió o no corresponde al digest esperado.")

    with zipfile.ZipFile(archive, "r") as package:
        entries = package.infolist()
        names = [entry.filename for entry in entries]
        check(len(names) == len(FILES) and set(names) == set(FILES),
              "El ZIP debe contener exactamente los cuatro archivos esperados.")

        for entry in entries:
            check(not entry.is_dir(), "No se admiten directorios en el ZIP.")
            check(stat.S_IFMT(entry.external_attr >> 16) in (0, stat.S_IFREG),
                  "El ZIP contiene un archivo de tipo no permitido.")
            check(not entry.flag_bits & 1, "No se admiten archivos cifrados.")
            check(entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                  "Método de compresión inesperado.")
            check(entry.file_size > 0, "Archivo vacío: " + entry.filename)
            check(getattr(entry, "orig_filename", entry.filename) == entry.filename,
                  "Nombre de archivo ambiguo.")
            if entry.filename == "manifest.json":
                check(entry.file_size <= 1024 * 1024, "Manifiesto demasiado grande.")
            if entry.filename == "SHA256SUMS":
                check(entry.file_size <= 4096, "SHA256SUMS demasiado grande.")

        destination.mkdir(mode=0o700)
        for name in FILES:
            target = destination / name
            descriptor = os.open(
                target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600
            )
            with os.fdopen(descriptor, "wb") as output:
                with package.open(name, "r") as source:
                    shutil.copyfileobj(source, output, 1024 * 1024)

    lines = (destination / "SHA256SUMS").read_text(encoding="ascii").splitlines()
    check(len(lines) == 3, "SHA256SUMS debe tener tres entradas.")
    seen = set()
    for line in lines:
        entry = re.fullmatch(
            r"([a-f0-9]{64})  (backend\.tar|frontend\.tar|manifest\.json)",
            line,
        )
        check(entry is not None, "Entrada inválida en SHA256SUMS.")
        digest, name = entry.groups()
        check(name not in seen, "Entrada duplicada en SHA256SUMS.")
        seen.add(name)
        check(sha256_file(destination / name) == digest,
              "Hash incorrecto: " + name)
    check(seen == set(PAYLOADS), "Faltan sumas de comprobación.")

    manifest = json.loads(
        (destination / "manifest.json").read_text(encoding="utf-8"),
        object_pairs_hook=unique_pairs,
    )
    check(isinstance(manifest, dict), "Manifiesto inválido.")
    check(type(manifest.get("schemaVersion")) is int and
          manifest["schemaVersion"] == 1, "Esquema de manifiesto no soportado.")
    check(manifest.get("platform") == "linux/amd64", "Plataforma inesperada.")

    source = manifest.get("source")
    check(isinstance(source, dict), "Falta la procedencia de CI.")
    check(source.get("event") == "push", "El artefacto no procede de un push.")
    check(source.get("ref") == "refs/heads/main",
          "El artefacto no procede de main.")
    for key in ("repository", "sha", "runId", "runAttempt"):
        check(source.get(key) == expected_source[key],
              "La procedencia no coincide: " + key)

    check(matches(
        r"aquasec/trivy:[0-9]+\.[0-9]+\.[0-9]+@sha256:[a-f0-9]{64}",
        manifest.get("trivyImage"),
    ), "La referencia de Trivy no está fijada por digest.")

    images = manifest.get("images")
    check(isinstance(images, dict) and set(images) == {"backend", "frontend"},
          "El manifiesto debe identificar las dos imágenes.")

    result = {
        "directory": str(destination),
        "manifest": str(destination / "manifest.json"),
    }
    for component in ("backend", "frontend"):
        image = images[component]
        check(isinstance(image, dict), "Registro de imagen inválido.")
        check(image.get("archive") == component + ".tar",
              "Nombre de archivo de imagen incorrecto.")
        check(image.get("sourceTag") == "netguard-" + component + ":container-check",
              "Referencia de imagen inesperada.")
        check(matches(r"sha256:[a-f0-9]{64}", image.get("imageId")),
              "ID de imagen inválido.")
        check(matches(r"[a-f0-9]{64}", image.get("smokeContainerId")),
              "Identificador del contenedor smoke inválido.")

        result[component + "_tar"] = str(destination / image["archive"])
        result[component + "_image_id"] = image["imageId"]

    return result

OCI_INDEX = "application/vnd.oci.image.index.v1+json"
OCI_MANIFEST = "application/vnd.oci.image.manifest.v1+json"


def verify_oci_archive(archive, expected_id, expected_user):
    check(matches(r"sha256:[a-f0-9]{64}", expected_id),
          "ID esperado inválido.")
    archive = Path(archive)
    check(archive.is_file() and not archive.is_symlink(),
          "El TAR debe ser un archivo regular.")

    with tarfile.open(archive, "r:") as package:
        entries = package.getmembers()
        members = {entry.name: entry for entry in entries}
        check(len(entries) == len(members), "El TAR contiene nombres duplicados.")

        for entry in entries:
            if entry.isdir():
                check(entry.name in ("blobs", "blobs/sha256"),
                      "Directorio inesperado en el TAR.")
                continue

            check(entry.isfile(), "Tipo de archivo no permitido en el TAR.")
            is_blob = matches(r"blobs/sha256/[a-f0-9]{64}", entry.name)
            check(is_blob or entry.name in
                  ("index.json", "manifest.json", "oci-layout"),
                  "Ruta inesperada en el TAR.")

            if is_blob:
                digest = hashlib.sha256()
                with package.extractfile(entry) as source:
                    for chunk in iter(lambda: source.read(1024 * 1024), b""):
                        digest.update(chunk)
                check(digest.hexdigest() == entry.name.rsplit("/", 1)[1],
                      "Blob OCI corrupto: " + entry.name)

        def read_json(name):
            entry = members.get(name)
            check(entry is not None and entry.isfile() and
                  0 < entry.size <= 4 * 1024 * 1024,
                  "Metadato OCI ausente o inválido: " + name)
            with package.extractfile(entry) as source:
                return json.loads(
                    source.read().decode("utf-8"),
                    object_pairs_hook=unique_pairs,
                )

        def blob_name(descriptor):
            check(isinstance(descriptor, dict), "Descriptor OCI inválido.")
            digest = descriptor.get("digest")
            check(matches(r"sha256:[a-f0-9]{64}", digest),
                  "Digest OCI inválido.")
            name = "blobs/sha256/" + digest[7:]
            entry = members.get(name)
            size = descriptor.get("size")
            check(type(size) is int and size >= 0 and
                  entry is not None and entry.isfile() and entry.size == size,
                  "Blob OCI ausente o de tamaño incorrecto.")
            return name

        layout = read_json("oci-layout")
        check(isinstance(layout, dict) and
              layout.get("imageLayoutVersion") == "1.0.0",
              "Formato OCI no soportado.")

        index = read_json("index.json")
        check(isinstance(index, dict) and index.get("schemaVersion") == 2 and
              index.get("mediaType") == OCI_INDEX,
              "Índice OCI inválido.")
        roots = index.get("manifests")
        check(isinstance(roots, list) and roots and
              all(isinstance(item, dict) for item in roots),
              "Descriptores raíz OCI inválidos.")

        digests = [item.get("digest") for item in roots]
        check(all(matches(r"sha256:[a-f0-9]{64}", digest)
                  for digest in digests) and
              len(set(digests)) == len(digests),
              "Digests raíz OCI inválidos o duplicados.")

        approved = [
            item for item in roots
            if item.get("digest") == expected_id
        ]
        check(len(approved) == 1 and
              approved[0].get("mediaType") == OCI_INDEX,
              "Se requiere un único índice OCI con el ID aprobado.")
        root = approved[0]
        extra_roots = [item for item in roots if item is not root]

        check(index.get("annotations") in (None, {}) and
              root.get("annotations") in (None, {}),
              "El TAR contiene referencias de imagen inesperadas.")

        root_document = read_json(blob_name(root))
        check(isinstance(root_document, dict) and
              root_document.get("schemaVersion") == 2 and
              root_document.get("mediaType") == OCI_INDEX,
              "Contenido del índice OCI inválido.")

        children = root_document.get("manifests")
        check(isinstance(children, list) and children and
              all(isinstance(child, dict) for child in children),
              "Descriptores de plataforma inválidos.")
        runtime = [
            child for child in children
            if child.get("platform") == {"os": "linux", "architecture": "amd64"}
        ]
        check(len(runtime) == 1,
              "Se requiere exactamente una imagen de ejecución linux/amd64.")

        runtime_document = None
        for child in children:
            check(child.get("mediaType") == OCI_MANIFEST,
                  "Tipo de manifiesto OCI inesperado.")
            document = read_json(blob_name(child))
            check(isinstance(document, dict) and
                  document.get("schemaVersion") == 2 and
                  document.get("mediaType") == OCI_MANIFEST,
                  "Manifiesto OCI inválido.")
            blob_name(document.get("config"))
            layers = document.get("layers")
            check(isinstance(layers, list), "Lista de capas inválida.")
            for layer in layers:
                blob_name(layer)

            if child is runtime[0]:
                runtime_document = document
            else:
                annotations = child.get("annotations")
                check(
                    child.get("platform") ==
                    {"os": "unknown", "architecture": "unknown"} and
                    isinstance(annotations, dict) and
                    annotations.get("vnd.docker.reference.type") ==
                    "attestation-manifest" and
                    annotations.get("vnd.docker.reference.digest") ==
                    runtime[0].get("digest"),
                    "El índice contiene una plataforma adicional no aprobada.",
                )

        attestation_type = (
            "application/vnd.docker.attestation.manifest.v1+json"
        )
        expected_subject = {
            "mediaType": OCI_MANIFEST,
            "digest": runtime[0]["digest"],
            "size": runtime[0]["size"],
        }

        for descriptor in extra_roots:
            check(
                set(descriptor) == {
                    "mediaType", "digest", "size",
                    "annotations", "artifactType",
                } and
                descriptor.get("mediaType") == OCI_MANIFEST and
                descriptor.get("artifactType") == attestation_type and
                descriptor.get("annotations") == {
                    "io.containerd.manifest.subject":
                        runtime[0]["digest"],
                },
                "Descriptor adicional de attestation no permitido.",
            )

            document = read_json(blob_name(descriptor))
            check(
                isinstance(document, dict) and
                set(document) == {
                    "schemaVersion", "mediaType", "artifactType",
                    "config", "layers", "subject",
                } and
                type(document.get("schemaVersion")) is int and
                document["schemaVersion"] == 2 and
                document.get("mediaType") == OCI_MANIFEST and
                document.get("artifactType") == attestation_type and
                document.get("subject") == expected_subject,
                "Attestation adicional ajena a la imagen aprobada.",
            )

            attestation_config = document.get("config")
            check(
                isinstance(attestation_config, dict) and
                set(attestation_config) <= {
                    "mediaType", "digest", "size", "data",
                } and
                attestation_config.get("mediaType") ==
                    "application/vnd.oci.empty.v1+json" and
                attestation_config.get("data") in (None, "e30="),
                "Configuración de attestation adicional inválida.",
            )
            check(
                read_json(blob_name(attestation_config)) == {},
                "La configuración de attestation debe estar vacía.",
            )

            layers = document.get("layers")
            check(isinstance(layers, list) and layers,
                  "La attestation adicional debe contener evidencias.")
            for layer in layers:
                check(
                    isinstance(layer, dict) and
                    set(layer) <= {
                        "mediaType", "digest", "size", "annotations",
                    } and
                    layer.get("mediaType") ==
                        "application/vnd.in-toto+json",
                    "Capa de attestation adicional no permitida.",
                )
                blob_name(layer)

        config_name = blob_name(runtime_document["config"])
        config = read_json(config_name)
        check(isinstance(config, dict) and config.get("os") == "linux" and
              config.get("architecture") == "amd64",
              "Configuración de plataforma incorrecta.")
        settings = config.get("config")
        check(isinstance(settings, dict) and settings.get("User") == expected_user,
              "El usuario de ejecución no corresponde al aprobado.")

        compatibility = read_json("manifest.json")
        check(isinstance(compatibility, list) and len(compatibility) == 1 and
              isinstance(compatibility[0], dict),
              "Manifiesto de compatibilidad inválido.")
        check(compatibility[0].get("RepoTags") in (None, []),
              "El TAR no debe restaurar etiquetas existentes.")
        check(compatibility[0].get("Config") == config_name,
              "La configuración de compatibilidad corresponde a otra imagen.")


def run_docker(args):
    try:
        result = subprocess.run(
            ["docker", *args],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            text=True,
            check=True,
            timeout=600,
        )
        return result.stdout.strip()
    except subprocess.CalledProcessError as error:
        if error.stdout:
            print(error.stdout, file=sys.stderr)
        raise


def load_prepared_images(prepared, docker=run_docker):
    users = {"backend": "65532:65532", "frontend": "101:101"}

    # Comprobar ambos archivos antes de importar la primera imagen.
    for component, user in users.items():
        verify_oci_archive(
            prepared[component + "_tar"],
            prepared[component + "_image_id"],
            user,
        )

    verified = {}
    template = (
        '{"id":{{json .Id}},"os":{{json .Os}},'
        '"architecture":{{json .Architecture}},"user":{{json .Config.User}}}'
    )
    for component, user in users.items():
        image_id = prepared[component + "_image_id"]
        output = docker(["image", "load", "--input", prepared[component + "_tar"]])
        if output:
            print(output)

        inspected = json.loads(
            docker(["image", "inspect", "--format", template, image_id]),
            object_pairs_hook=unique_pairs,
        )
        check(isinstance(inspected, dict) and inspected.get("id") == image_id,
              "Docker no conserva el ID aprobado: " + component)
        check(inspected.get("os") == "linux" and
              inspected.get("architecture") == "amd64",
              "Docker informa otra plataforma: " + component)
        check(inspected.get("user") == user,
              "Docker informa otro usuario: " + component)
        verified[component] = image_id

    return verified

def required(name):
    value = os.environ.get(name)
    check(value and "\r" not in value and "\n" not in value,
          "Variable inválida: " + name)
    return value


def main():
    root = Path(required("RUNNER_TEMP")).resolve(strict=True)
    workspace = Path(required("GITHUB_WORKSPACE")).resolve(strict=True)
    archive = Path(required("NETGUARD_RELEASE_ZIP"))
    directory = archive.parent

    check(root != workspace and workspace not in root.parents,
          "RUNNER_TEMP debe quedar fuera del checkout.")
    check(directory.parent == root and
          matches(r"netguard-release-[A-Za-z0-9]{6}", directory.name),
          "La carpeta no corresponde a una descarga temporal del release.")
    check(directory.is_dir() and not directory.is_symlink() and
          directory.resolve(strict=True) == directory,
          "La carpeta de descarga no es verificable.")
    check(archive.name == "tested-images.zip" and archive.is_file() and
          not archive.is_symlink(), "Ruta del ZIP inválida.")

    result = prepare_images(
        archive,
        directory / "images",
        {
            "repository": required("GITHUB_REPOSITORY"),
            "sha": required("NETGUARD_RELEASE_SHA"),
            "runId": required("NETGUARD_RELEASE_CI_RUN_ID"),
            "runAttempt": required("NETGUARD_RELEASE_CI_RUN_ATTEMPT"),
        },
        required("NETGUARD_RELEASE_ARTIFACT_DIGEST"),
    )

    loaded = load_prepared_images(result)
    print(json.dumps({"loadedImages": loaded}, indent=2))

    if os.environ.get("GITHUB_ACTIONS") == "true":
        check(sys.platform == "linux", "Actions requiere Linux.")
        output_file = Path(required("GITHUB_OUTPUT"))
        output_stat = output_file.lstat()
        check(stat.S_ISREG(output_stat.st_mode) and
              not output_file.is_symlink() and
              output_stat.st_uid == os.getuid(),
              "GITHUB_OUTPUT debe ser un archivo propio y verificable.")
        with output_file.open("a", encoding="utf-8", newline="\n") as output:
            for name, value in result.items():
                check("\r" not in value and "\n" not in value,
                      "Salida incompatible con GITHUB_OUTPUT.")
                output.write(f"{name}={value}\n")

    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("Preparación de imágenes fallida: " + str(error), file=sys.stderr)
        sys.exit(1)