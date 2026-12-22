# Snapmaker's own U1 firmware in Klipper's batch mode, with a virtual object on the bed.
FROM debian:bookworm-slim AS build
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
      git ca-certificates make gcc libc6-dev python3 \
      gcc-arm-none-eabi libnewlib-arm-none-eabi > /dev/null
ARG FIRMWARE_COMMIT=ec74215dee20
RUN git clone -q https://github.com/Snapmaker/u1-klipper.git /firmware && git -C /firmware checkout -q ${FIRMWARE_COMMIT}
WORKDIR /firmware
# Klippy needs each board's message list. Building the board code is the only way to get it.
RUN mkdir /boards && set -e; for b in at32f403a at32f415; do \
      rm -rf out .config; cp lava/${b}_config .config; make -s olddefconfig > /dev/null; \
      make -j4 > /tmp/${b}.log 2>&1 || test -s out/klipper.dict; \
      cp out/klipper.dict /boards/${b}.dict; done
RUN cd klippy/chelper && gcc -O2 -shared -fPIC -o c_helper.so *.c && rm -rf /firmware/.git /firmware/out /firmware/lib

FROM debian:bookworm-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
      gcc libc6-dev python3 python3-cffi python3-greenlet python3-jinja2 python3-serial python3-numpy python3-scipy python3-paho-mqtt > /dev/null \
      && rm -rf /var/lib/apt/lists/*
COPY --from=build /firmware /firmware
COPY --from=build /boards /boards
RUN touch /firmware/klippy/chelper/c_helper.so
COPY virtual_u1.py /firmware/klippy/extras/virtual_u1.py
COPY run.py overrides.cfg /check/
ENTRYPOINT ["python3", "/check/run.py"]
