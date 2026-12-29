"""Shared cartridge header for the game and standalone verification ROMs."""


def set_header(b, title, code):
    b[4:0xa0]=bytes.fromhex('24ffae51699aa2213d84820a84e409ad11248b98c0817f21a352be199309ce2010464a4af82731ec58c7e83382e3cebf85f4df94ce4b09c194568ac01372a7fc9f844d73a3ca9a615897a327fc039876231dc7610304ae56bf38840040a70efdff52fe036f9530f197fbc08560d68025a963be03014e38e2f9a234ffbb3e0344780090cb88113a9465c07c6387f03cafd625e48b380aac7221d4f807')
    assert len(title.encode('ascii'))<=12 and len(code)==4
    b[0xa0:0xac]=title.encode('ascii').ljust(12,b' ')
    b[0xac:0xb0]=code.encode('ascii')
    b[0xb0:0xb2]=b'00'
    b[0xb2]=0x96
    b[0xb3:0xbd]=bytes(10)
    b[0xbd]=(-sum(b[0xa0:0xbd])-0x19)&255
